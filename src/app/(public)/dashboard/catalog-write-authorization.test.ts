import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// CATALOG-WRITE-AUTH-1 (Patch 7): which client may write which catalog
// column, driven through the real Server Actions.
//
// Two doubles share one in-memory database:
//
//   * the SESSION client models what an author's own Supabase session is
//     allowed to do: RLS ownership (a row is written only where
//     author_id = the caller) AND, in the "migrated" ACL mode, the exact
//     column grants PARSED FROM the migration file itself. A write naming
//     a column outside those grants fails with 42501, as Postgres does.
//     In the "pre-migration" mode it holds the old table-level grants.
//   * the CATALOG WRITER models the service-role client: no RLS, no
//     column limits. Its only ownership boundary is the filters the
//     action puts on the write, which is exactly what these tests pin.
//
// Every legitimate path must work in BOTH ACL modes (rollout
// compatibility: the new application runs against the old ACL until the
// migration is applied, and against the new ACL after), and no protected
// column may ever be written through the session client.
//
// CATALOG-STORAGE-PATH-AUTH-1 (Patch 8) adds a third mode,
// "storage-path-migrated": the Patch 7 ACL with books INSERT narrowed by
// migration 20260924141734, again PARSED FROM that migration. Every
// legitimate path must work under all three. Section 7 pins Patch 8 itself.
//
// BUNDLE-MEMBERSHIP-AUTH-1 (Patch 13) adds a fourth mode,
// "membership-migrated": the Patch 8 ACL plus migration 20260926061037,
// under which the session may no longer insert or delete bundle_books
// rows at all. The catalog writer additionally models the two service-role
// membership functions (create_bundle_with_membership /
// replace_bundle_membership) of migration 20260926061034, and the session
// cannot call them (their EXECUTE is service_role only). Every legitimate
// path must work under all four.

class RedirectSignal extends Error {
  constructor(public target: string) {
    super(`REDIRECT:${target}`);
  }
}
const mockRedirect = vi.fn((url: string) => {
  throw new RedirectSignal(url);
});
// ADMIN-3-REVIEW: book_reviews reads/writes replaced by a settable
// double (default: nothing pending, approval valid); see
// src/lib/book-reviews-test-double.ts.
vi.mock("@/lib/book-reviews", async (importOriginal) => {
  const { bookReviewsDouble } = await import("@/lib/book-reviews-test-double");
  return bookReviewsDouble(await importOriginal<object>());
});
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// BUILD 3: the author's Payment & tax readiness, as a yes/no double.
vi.mock("@/lib/author-tax-readiness", () => ({
  BUNDLE_PAYMENT_DETAILS_MISSING_MESSAGE: "bundle payment details missing",
  readPaymentDetailsReadiness: vi.fn(async () => "ready"),
  readAuthorPaymentDetailsReadinessAsStaff: vi.fn(async () => "ready"),
  readOwnPaymentDetailsState: vi.fn(async () => ({ ok: true, hasTaxDetails: true, hasBankAccount: true })),
}));
vi.mock("next/headers", () => ({ cookies: () => Promise.resolve({ get: () => undefined }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ __emailAdmin: true }) }));
vi.mock("@/lib/email", () => ({ sendNewBookEmails: vi.fn(async () => undefined) }));
// B6: the follower emails are scheduled with after(); run them at once.
vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
// F4 (P4): performPublish now reads the book's rights declaration
// (src/lib/book-rights.ts). This suite is about catalog writes, so the
// declaration is present and recording succeeds; the rights gate itself
// is covered in dashboard/books/f4-rights-pen-name.test.ts.
vi.mock("@/lib/book-rights", () => ({
  getRightsDeclarationState: async () => ({ kind: "present", declaration: { basis: "own_rights" } }),
  recordRightsDeclaration: async () => ({ ok: true }),
}));

let recoveryActive = false;
vi.mock("@/lib/recovery-guard", () => ({
  redirectIfRecoverySessionActive: vi.fn(async () => {
    if (recoveryActive) mockRedirect("/reset-password");
  }),
}));

// ------------------------------------------------------------
// The ACL, read from the migration -- never restated by hand.
// ------------------------------------------------------------
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const MIGRATION_PATH = path.join(
  REPO_ROOT,
  "supabase/migrations/20260924101853_catalog_write_authorization.sql",
);
const STORAGE_PATH_MIGRATION_PATH = path.join(
  REPO_ROOT,
  "supabase/migrations/20260924141734_catalog_storage_path_authorization.sql",
);
const SCHEMA_PATH = path.join(REPO_ROOT, "supabase/schema.sql");

function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, "");
}

type ColumnGrants = Record<"books" | "bundles", { insert: string[]; update: string[] }>;

function parseAuthenticatedColumnGrants(sql: string): ColumnGrants {
  const grants: ColumnGrants = {
    books: { insert: [], update: [] },
    bundles: { insert: [], update: [] },
  };
  const pattern =
    /grant\s+(insert|update)\s*\(([^)]*)\)\s*on\s+(?:table\s+)?public\.(books|bundles)\s+to\s+authenticated\s*;/gi;
  for (const match of stripSqlComments(sql).matchAll(pattern)) {
    const privilege = match[1].toLowerCase() as "insert" | "update";
    const table = match[3].toLowerCase() as "books" | "bundles";
    grants[table][privilege].push(
      ...match[2].split(",").map((c) => c.trim()).filter(Boolean),
    );
  }
  return grants;
}

// Every statement that grants or revokes anything on books/bundles,
// normalised, so the two build paths can be compared statement for
// statement.
function catalogAclStatements(sql: string): string[] {
  const statements = stripSqlComments(sql)
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim().toLowerCase())
    .filter((s) => /^(grant|revoke)\b/.test(s) && /\bon (table )?public\.(books|bundles)\b/.test(s));
  return statements;
}

const migrationSql = readFileSync(MIGRATION_PATH, "utf8");
const schemaSql = readFileSync(SCHEMA_PATH, "utf8");
const MIGRATED_GRANTS = parseAuthenticatedColumnGrants(migrationSql);
const storagePathMigrationSql = readFileSync(STORAGE_PATH_MIGRATION_PATH, "utf8");
// Patch 8 rewrites the books ACL only; bundles keeps Patch 7's grants.
const STORAGE_PATH_GRANTS: ColumnGrants = {
  books: parseAuthenticatedColumnGrants(storagePathMigrationSql).books,
  bundles: MIGRATED_GRANTS.bundles,
};

// The columns each legitimate session-client path named when Patch 7 was
// written. This is the inventory THAT migration's grants must equal -- no
// more, no less. Patch 8 then removes cover_path and file_path from the
// books INSERT list (createBook's insert moved to the trusted writer); see
// section 7 for the Patch 8 inventory.
const EXPECTED_GRANTS: ColumnGrants = {
  books: {
    insert: [
      "id", "author_id", "title", "subtitle", "description", "keywords", "isbn", "language",
      "publisher", "edition", "original_publication_date", "genre", "series_id",
      "series_position", "price_all", "cover_path", "file_path",
    ],
    update: ["series_id", "series_position"],
  },
  bundles: {
    insert: ["author_id", "title", "description", "price_all"],
    update: [],
  },
};

const PROTECTED_COLUMNS = ["status", "price_all", "published_at", "author_id", "price_cents", "created_at", "updated_at"];

// ------------------------------------------------------------
// The in-memory database and its two clients.
// ------------------------------------------------------------
type Row = Record<string, unknown>;
type Filter =
  | { kind: "eq"; column: string; value: unknown }
  | { kind: "is"; column: string; value: null }
  | { kind: "in"; column: string; value: unknown[] }
  // F4 (N1): performPublish's description guard.
  | { kind: "neq"; column: string; value: unknown }
  | { kind: "notNull"; column: string };

const filterValue = (filter: Filter | undefined): unknown =>
  filter && filter.kind !== "notNull" ? filter.value : undefined;
type Via = "session" | "catalog-writer";
type Write = {
  via: Via;
  table: string;
  op: "insert" | "update" | "delete" | "rpc";
  payload: unknown;
  filters: Filter[];
  rowsChanged: number;
  denied: boolean;
};
type AclMode = "pre-migration" | "migrated" | "storage-path-migrated" | "membership-migrated";

const USER_ID = "a1b2c3d4-1111-4111-8111-abcdef111111";
const OTHER_AUTHOR = "b2c3d4e5-9999-4999-8999-abcdef999999";
const BOOK_ID = "c3d4e5f6-2222-4222-8222-abcdef222222";
const BUNDLE_ID = "bundle-1";
const SERIES_ID = "series-1";

let tables: Record<string, Row[]> = {};
let writes: Write[] = [];
let events: string[] = [];
let aclMode: AclMode = "migrated";
// Forces the NEXT catalog-writer update to report this many rows, to
// model a zero-row or multi-row result without touching the rows.
let forcedCatalogWriterRowCount: number | null = null;
// Forces the NEXT catalog-writer INSERT's result (Patch 8), without
// inserting anything: a row list, or a database error.
let forcedCatalogWriterInsertResult:
  | { data: Row[] | null; error: { code: string; message: string } | null }
  | null = null;
// Forces the NEXT membership RPC's result, without writing anything.
let forcedRpcResult: { data: unknown; error: { code: string; message: string } | null } | null = null;
// F5 (C5): forces the NEXT catalog-writer update of librum_choice_at to
// fail with this error (or to throw), without changing any row.
let forcedPickClearError: { code: string; message: string } | "throw" | null = null;
// Objects the session's storage double can download (temporary uploads).
let storedObjects: Record<string, Buffer> = {};

const OWNED_TABLES = new Set(["books", "bundles"]);
const INSERT_DEFAULTS: Record<string, Row> = {
  books: { status: "draft", price_cents: 0, published_at: null, preview_text: "" },
  bundles: { status: "draft", price_cents: 0 },
};

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((f) => {
    // SQL: NULL <> x is not true, so a null column never matches neq.
    if (f.kind === "neq") return row[f.column] != null && row[f.column] !== f.value;
    if (f.kind === "notNull") return row[f.column] != null;
    if (f.kind === "eq") return f.value !== null && row[f.column] === f.value;
    if (f.kind === "is") return row[f.column] === null;
    return f.value.includes(row[f.column]);
  });
}

function sessionMayWriteMembership(): boolean {
  return aclMode !== "membership-migrated";
}

function sessionMayWrite(table: string, op: "insert" | "update", keys: string[]): boolean {
  if (table === "bundle_books") return sessionMayWriteMembership();
  if (aclMode === "pre-migration" || !OWNED_TABLES.has(table)) return true;
  const grants = aclMode === "migrated" ? MIGRATED_GRANTS : STORAGE_PATH_GRANTS;
  const granted = grants[table as "books" | "bundles"][op];
  return keys.every((k) => granted.includes(k));
}

function sessionRlsVisible(table: string, row: Row): boolean {
  if (!OWNED_TABLES.has(table)) return true;
  return row.status === "published" || row.author_id === USER_ID;
}

function builder(table: string, via: Via) {
  let op: "select" | "insert" | "update" | "delete" = "select";
  let payload: unknown;
  let columns = "*";
  let returning = false;
  let single: "single" | "maybe" | null = null;
  const filters: Filter[] = [];

  async function execute() {
    const rows = (tables[table] ??= []);
    const rlsScoped = (r: Row) =>
      via === "catalog-writer" || !OWNED_TABLES.has(table) || r.author_id === USER_ID;

    if (op === "select") {
      let data: Row[] = rows
        .filter((r) => (via === "session" ? sessionRlsVisible(table, r) : true))
        .filter((r) => matches(r, filters))
        .map((r) => ({ ...r }));
      if (table === "bundle_books" && columns.includes("books(")) {
        data = data.map((r) => ({ ...r, books: tables.books.find((b) => b.id === r.book_id) ?? null }));
      }
      if (table === "bundle_books" && columns.includes("bundles!inner")) {
        const statusFilter = filters.find((f) => f.column === "bundles.status");
        data = rows
          .filter((r) => r.book_id === filterValue(filters.find((f) => f.column === "book_id")))
          .filter((r) => {
            const b = tables.bundles.find((x) => x.id === r.bundle_id);
            return !!b && (!statusFilter || b.status === filterValue(statusFilter));
          });
      }
      if (single === "single") {
        return data.length === 1 ? { data: data[0], error: null } : { data: null, error: { code: "PGRST116" } };
      }
      if (single === "maybe") return { data: data[0] ?? null, error: null };
      return { data, error: null };
    }

    if (op === "insert") {
      const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
      if (via === "catalog-writer" && forcedCatalogWriterInsertResult !== null) {
        const forced = forcedCatalogWriterInsertResult;
        forcedCatalogWriterInsertResult = null;
        writes.push({ via, table, op, payload, filters: [], rowsChanged: forced.data?.length ?? 0, denied: false });
        return forced;
      }
      const keys = [...new Set(list.flatMap((r) => Object.keys(r)))];
      const denied =
        via === "session" &&
        (!sessionMayWrite(table, "insert", keys) ||
          (OWNED_TABLES.has(table) && list.some((r) => r.author_id !== USER_ID)));
      if (denied) {
        writes.push({ via, table, op, payload, filters: [], rowsChanged: 0, denied: true });
        return { data: null, error: { code: "42501", message: "permission denied" } };
      }
      const inserted = list.map((r) => ({
        ...(INSERT_DEFAULTS[table] ?? {}),
        id: r.id ?? `${table}-new-${rows.length + 1}`,
        ...r,
      }));
      rows.push(...inserted);
      writes.push({ via, table, op, payload, filters: [], rowsChanged: inserted.length, denied: false });
      const returned = inserted.map((r) => ({ id: r.id }));
      if (!returning) return { data: null, error: null };
      if (single) return { data: returned[0] ?? null, error: null };
      return { data: returned, error: null };
    }

    if (op === "delete") {
      if (via === "session" && table === "bundle_books" && !sessionMayWriteMembership()) {
        writes.push({ via, table, op, payload: undefined, filters: [...filters], rowsChanged: 0, denied: true });
        return { data: null, error: { code: "42501", message: "permission denied" } };
      }
      const doomed = rows.filter((r) => rlsScoped(r) && matches(r, filters));
      tables[table] = rows.filter((r) => !doomed.includes(r));
      writes.push({ via, table, op, payload: undefined, filters: [...filters], rowsChanged: doomed.length, denied: false });
      return { data: null, error: null };
    }

    // update
    const keys = Object.keys(payload as Row);
    if (via === "session" && !sessionMayWrite(table, "update", keys)) {
      writes.push({ via, table, op, payload, filters: [...filters], rowsChanged: 0, denied: true });
      return { data: null, error: { code: "42501", message: "permission denied" } };
    }
    const changed = rows.filter((r) => rlsScoped(r) && matches(r, filters));
    if (via === "catalog-writer" && forcedPickClearError !== null && keys.includes("librum_choice_at")) {
      const forced = forcedPickClearError;
      forcedPickClearError = null;
      writes.push({ via, table, op, payload, filters: [...filters], rowsChanged: 0, denied: false });
      if (forced === "throw") throw new Error("network down");
      return { data: null, error: forced };
    }
    if (via === "catalog-writer" && forcedCatalogWriterRowCount !== null) {
      const count = forcedCatalogWriterRowCount;
      forcedCatalogWriterRowCount = null;
      writes.push({ via, table, op, payload, filters: [...filters], rowsChanged: count, denied: false });
      return { data: Array.from({ length: count }, (_, i) => ({ id: `row-${i}` })), error: null };
    }
    for (const r of changed) Object.assign(r, payload as Row);
    writes.push({ via, table, op, payload, filters: [...filters], rowsChanged: changed.length, denied: false });
    return { data: returning ? changed.map((r) => ({ id: r.id })) : null, error: null };
  }

  const chain: Record<string, unknown> = {
    select: (cols?: string) => {
      if (op === "select") columns = cols ?? "*";
      else returning = true;
      return chain;
    },
    insert: (p: unknown) => ((op = "insert"), (payload = p), chain),
    update: (p: unknown) => ((op = "update"), (payload = p), chain),
    delete: () => ((op = "delete"), chain),
    eq: (column: string, value: unknown) => (filters.push({ kind: "eq", column, value }), chain),
    is: (column: string, value: null) => (filters.push({ kind: "is", column, value }), chain),
    in: (column: string, value: unknown[]) => (filters.push({ kind: "in", column, value }), chain),
    neq: (column: string, value: unknown) => (filters.push({ kind: "neq", column, value }), chain),
    not: (column: string, operator: string, value: unknown) => {
      if (operator !== "is" || value !== null) throw new Error(`unsupported not(${operator})`);
      filters.push({ kind: "notNull", column });
      return chain;
    },
    order: () => chain,
    returns: () => chain,
    single: () => ((single = "single"), chain),
    maybeSingle: () => ((single = "maybe"), chain),
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      execute().then(onFulfilled, onRejected),
  };
  return chain;
}

let signedIn = true;
const sessionClient = {
  auth: {
    getUser: async () => {
      events.push("session:getUser");
      return { data: { user: signedIn ? { id: USER_ID } : null } };
    },
  },
  from: (table: string) => builder(table, "session"),
  storage: {
    from: (bucket: string) => ({
      upload: async (p: string): Promise<{ error: { message: string } | null }> => (
        events.push(`upload:${bucket}:${p}`), { error: null }
      ),
      remove: async (_paths: string[]) => ({ error: null }),
      download: async (p: string) => {
        events.push(`download:${bucket}:${p}`);
        const bytes = storedObjects[`${bucket}:${p}`];
        return bytes
          ? { data: new Blob([new Uint8Array(bytes)]), error: null }
          : { data: null, error: { message: "not found" } };
      },
    }),
  },
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sessionClient }));

// The two bundle writers the application calls, as the catalog writer
// (service_role) sees them: one transaction each, re-validating the
// selection (and, for an update, the compare-and-set) and returning the
// resulting state. Nothing is written unless everything holds.
type MembershipArgs = {
  p_bundle_id: string;
  p_author_id: string;
  p_book_ids: string[];
  p_title?: string;
  p_description?: string;
  p_price_all?: number;
  p_expected_status?: string | null;
  p_check_expected_price_all?: boolean;
  p_expected_price_all?: number | null;
};
function membershipRpc(fn: string, args: MembershipArgs) {
  const refuse = (message: string) => ({ data: null, error: { code: "P0001", message } });
  if (forcedRpcResult !== null) {
    const forced = forcedRpcResult;
    forcedRpcResult = null;
    writes.push({ via: "catalog-writer", table: "bundle_books", op: "rpc", payload: { fn, args }, filters: [], rowsChanged: 0, denied: false });
    return forced;
  }
  const ids = args.p_book_ids ?? [];
  const valid =
    ids.length >= 2 &&
    new Set(ids).size === ids.length &&
    ids.every((id) => (tables.books ?? []).some((b) => b.id === id && b.author_id === args.p_author_id && b.status === "published"));
  const record = (rowsChanged: number) =>
    writes.push({ via: "catalog-writer", table: "bundle_books", op: "rpc", payload: { fn, args }, filters: [], rowsChanged, denied: false });
  if (fn === "create_bundle_with_membership") {
    if (!valid) return record(0), refuse("bundle membership: invalid selection");
    (tables.bundles ??= []).push({
      ...INSERT_DEFAULTS.bundles,
      id: args.p_bundle_id,
      author_id: args.p_author_id,
      title: args.p_title,
      description: args.p_description,
      price_all: args.p_price_all,
    });
  } else if (fn === "update_bundle_with_membership") {
    const row = (tables.bundles ?? []).find((b) => b.id === args.p_bundle_id && b.author_id === args.p_author_id);
    if (!row) return record(0), refuse("bundle update: bundle not found for this author");
    if (
      (args.p_expected_status != null && row.status !== args.p_expected_status) ||
      (args.p_check_expected_price_all === true && row.price_all !== args.p_expected_price_all)
    ) {
      record(0);
      return { data: null, error: { code: "LB409", message: "bundle update: the bundle changed since it was read" } };
    }
    if (!valid) return record(0), refuse("bundle membership: refused");
    Object.assign(row, { title: args.p_title, description: args.p_description, price_all: args.p_price_all });
  } else {
    throw new Error(`unexpected rpc: ${fn}`);
  }
  tables.bundle_books = [
    ...(tables.bundle_books ?? []).filter((r) => r.bundle_id !== args.p_bundle_id),
    ...ids.map((id) => ({ bundle_id: args.p_bundle_id, book_id: id })),
  ];
  record(ids.length);
  const bundleRow = (tables.bundles ?? []).find((b) => b.id === args.p_bundle_id)!;
  return {
    data: ids.map((id) => ({
      member_bundle_id: args.p_bundle_id,
      member_book_id: id,
      ...(fn === "update_bundle_with_membership"
        ? {
            bundle_title: bundleRow.title,
            bundle_description: bundleRow.description,
            bundle_price_all: bundleRow.price_all,
            bundle_status: bundleRow.status,
          }
        : {}),
    })),
    error: null,
  };
}

// The session may not execute either function (EXECUTE is service_role
// only), in every ACL mode: migration 20260926061034 creates them that way.
(sessionClient as Record<string, unknown>).rpc = async (fn: string, args: unknown) => {
  writes.push({ via: "session", table: "bundle_books", op: "rpc", payload: { fn, args }, filters: [], rowsChanged: 0, denied: true });
  return { data: null, error: { code: "42501", message: `permission denied for function ${fn}` } };
};

// PEN-2 (L10, C9): covers are uploaded and removed with the catalog
// writer (service role). Its storage double records the same
// "upload:<bucket>:<key>" events as the session's, plus a "writer-"
// marker so a test can tell which client made the call.
let failWriterCoverUpload = false;
// ADMIN-3-REVIEW (M5): manuscripts' final keys are written by the
// catalog writer too; this fails only those uploads.
let failWriterManuscriptUpload = false;
const writerRemoved: string[] = [];
const catalogWriter = {
  from: (table: string) => builder(table, "catalog-writer"),
  rpc: async (fn: string, args: MembershipArgs) => membershipRpc(fn, args),
  storage: {
    from: (bucket: string) => ({
      upload: async (p: string): Promise<{ error: { message: string } | null }> => {
        events.push(`upload:${bucket}:${p}`, `writer-upload:${bucket}`);
        return failWriterCoverUpload || (bucket === "manuscripts" && failWriterManuscriptUpload)
          ? { error: { message: "boom" } }
          : { error: null };
      },
      remove: async (paths: string[]) => {
        events.push(`writer-remove:${bucket}`);
        writerRemoved.push(...paths);
        return { error: null };
      },
    }),
  },
};
const mockCreateCatalogWriteClient = vi.fn(() => {
  events.push("createCatalogWriteClient");
  return catalogWriter;
});
// PEN-NAMES-1: the pen name box resolves through the server-only pen
// name writer; here it always resolves to the author's default.
vi.mock("@/lib/pen-name-write-client", () => ({
  resolveOwnPenNameId: async () => ({ ok: true, penNameId: "f0000000-0000-4000-8000-00000000pen0" }),
}));
vi.mock("@/lib/catalog-write-client", () => ({
  createCatalogWriteClient: () => mockCreateCatalogWriteClient(),
}));

const { unpublishBook } = await import("./books/actions");
const { createBundle, updateBundle, publishBundle, unpublishBundle } = await import("./bundles/actions");
const { deleteSeries } = await import("./series/actions");
// The one value resolveMaintenanceMode() treats as active (not exported
// by src/lib/maintenance-mode.ts; pinned by maintenance-mode.test.ts).
const MAINTENANCE_ACTIVE_VALUE = "active";
const maintenance = () => vi.stubEnv("ALL_CUTOVER_MAINTENANCE_MODE", MAINTENANCE_ACTIVE_VALUE);

// ------------------------------------------------------------
// Fixtures.
// ------------------------------------------------------------
function bundleForm(price: string, title = "Bundle, edited"): FormData {
  const fd = new FormData();
  fd.set("title", title);
  fd.set("description", "Two books");
  fd.set("price", price);
  fd.append("bookIds", "book-a");
  fd.append("bookIds", "book-b");
  return fd;
}

function dupBundleForm(): FormData {
  const fd = bundleForm("299", "Dup");
  fd.append("bookIds", "book-a");
  return fd;
}

function otherBookBundleForm(): FormData {
  const fd = new FormData();
  fd.set("title", "Cross");
  fd.set("description", "");
  fd.set("price", "0");
  fd.append("bookIds", "book-a");
  fd.append("bookIds", "book-b2");
  return fd;
}

function seed(overrides: { book?: Row; bundle?: Row } = {}) {
  tables.books = [
    {
      id: BOOK_ID, author_id: USER_ID, title: "Book", status: "draft", price_all: 0, price_cents: 0,
      published_at: null, cover_path: "c.png", file_path: "f.epub", language: "sq",
      description: "A real description.", series_id: SERIES_ID, series_position: 2, ...overrides.book,
    },
    { id: "book-a", author_id: USER_ID, status: "published", price_all: 0, price_cents: 0, series_id: SERIES_ID, series_position: 1 },
    { id: "book-b", author_id: USER_ID, status: "published", price_all: 0, price_cents: 0, series_id: null, series_position: null },
    { id: "book-other", author_id: OTHER_AUTHOR, status: "draft", price_all: 0, price_cents: 0, series_id: SERIES_ID, series_position: 1 },
  ];
  tables.bundles = [
    { id: BUNDLE_ID, author_id: USER_ID, title: "Bundle", description: "", status: "draft", price_all: 0, price_cents: 0, ...overrides.bundle },
    { id: "bundle-other", author_id: OTHER_AUTHOR, title: "Other", status: "published", price_all: 0, price_cents: 0 },
  ];
  tables.bundle_books = [
    { bundle_id: BUNDLE_ID, book_id: "book-a" },
    { bundle_id: BUNDLE_ID, book_id: "book-b" },
  ];
  tables.series = [{ id: SERIES_ID, author_id: USER_ID, title: "Series" }];
}

const bookRow = (id = BOOK_ID) => tables.books.find((b) => b.id === id)!;
const bundleRow = (id = BUNDLE_ID) => tables.bundles.find((b) => b.id === id)!;

async function redirectOf(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.target;
    throw error;
  }
  return "<no redirect>";
}

// BD15 P5b-3a: a successful unpublish goes back to the editor, a draft now.
const UNPUBLISHED_TARGET = `/dashboard/books/${BOOK_ID}/editor?tab=details&success=${encodeURIComponent("Libri u hoq nga shitja. Tani është draft.")}`;

function openPaidPublishing() {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "staging");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://erhzpapqwyfjotliqdjo.supabase.co");
  vi.stubEnv("PAID_PUBLISHING_MODE", "controlled_staging_publishing_test");
}

const catalogWrites = () => writes.filter((w) => w.via === "catalog-writer");
const sessionWritesTo = (table: string) =>
  writes.filter((w) => w.via === "session" && w.table === table);
const writtenKeys = (w: Write) =>
  (Array.isArray(w.payload) ? (w.payload as Row[]) : [w.payload as Row]).flatMap((r) => Object.keys(r ?? {}));

beforeEach(() => {
  vi.unstubAllEnvs();
  tables = {};
  writes = [];
  events = [];
  aclMode = "migrated";
  signedIn = true;
  recoveryActive = false;
  forcedCatalogWriterRowCount = null;
  forcedCatalogWriterInsertResult = null;
  forcedRpcResult = null;
  forcedPickClearError = null;
  storedObjects = {};
  failWriterCoverUpload = false;
  failWriterManuscriptUpload = false;
  writerRemoved.length = 0;
  mockRedirect.mockClear();
  mockCreateCatalogWriteClient.mockClear();
  seed();
});
afterEach(() => vi.unstubAllEnvs());

// ============================================================
// 1. The ACL itself: migration and schema.sql, read as text.
// ============================================================
describe("the migration's grants are exactly the inventoried columns", () => {
  it("authenticated INSERT/UPDATE column grants equal the application inventory", () => {
    for (const table of ["books", "bundles"] as const) {
      expect([...MIGRATED_GRANTS[table].insert].sort()).toEqual([...EXPECTED_GRANTS[table].insert].sort());
      expect([...MIGRATED_GRANTS[table].update].sort()).toEqual([...EXPECTED_GRANTS[table].update].sort());
    }
  });

  it("status is never insertable, and no protected column is ever updatable, on either table", () => {
    for (const sql of [migrationSql, schemaSql]) {
      const grants = parseAuthenticatedColumnGrants(sql);
      for (const table of ["books", "bundles"] as const) {
        expect(grants[table].insert).not.toContain("status");
        expect(grants[table].insert).not.toContain("price_cents");
        expect(grants[table].insert).not.toContain("published_at");
        expect(grants[table].insert).not.toContain("created_at");
        expect(grants[table].insert).not.toContain("updated_at");
        for (const column of PROTECTED_COLUMNS) {
          expect(grants[table].update).not.toContain(column);
        }
      }
    }
  });

  // PEN-2 (E1, 20261019222500): anon no longer reads books or bundles at
  // all (public reads go through public_books/public_bundles), so
  // schema.sql keeps only authenticated's SELECT, DELETE; the historical
  // migration is unchanged.
  it("table-level grants are exactly SELECT, DELETE to authenticated (plus SELECT to anon in the historical migration only)", () => {
    for (const sql of [migrationSql, schemaSql]) {
      const statements = catalogAclStatements(sql);
      for (const table of ["books", "bundles"]) {
        const tableLevelGrants = statements.filter(
          (s) =>
            s.startsWith("grant") &&
            !s.slice(0, s.indexOf(" on ")).includes("(") &&
            s.includes(` on public.${table} `),
        );
        expect(tableLevelGrants).toEqual([
          ...(sql === migrationSql ? [`grant select on public.${table} to anon`] : []),
          `grant select, delete on public.${table} to authenticated`,
        ]);
      }
      for (const statement of statements) {
        if (!statement.startsWith("grant")) continue;
        const privileges = statement.slice("grant".length, statement.indexOf(" on ")).trim();
        const tableLevel = !privileges.includes("(");
        if (tableLevel) {
          // Neither DML writes nor the non-DML capabilities the reset
          // removes: TRUNCATE, REFERENCES, TRIGGER, MAINTAIN.
          expect(privileges).not.toMatch(
            /\b(insert|update|all|truncate|references|trigger|maintain)\b/,
          );
        } else {
          // Column grants go to authenticated only, and never REFERENCES.
          expect(statement).toMatch(/ to authenticated$/);
          expect(privileges).not.toMatch(/\breferences\b/);
        }
        expect(statement).not.toMatch(/\bto public\b/);
        if (/\bto anon\b/.test(statement)) {
          expect(privileges).toBe("select");
        }
      }
    }
  });

  it("resets every PUBLIC, anon and authenticated privilege before any grant on the table", () => {
    for (const sql of [migrationSql, schemaSql]) {
      const statements = catalogAclStatements(sql);
      for (const table of ["books", "bundles"]) {
        const onTable = statements.filter((s) => s.includes(` on public.${table} `) || s.endsWith(` on public.${table}`));
        expect(onTable[0]).toBe(`revoke all on public.${table} from public, anon, authenticated`);
        // The reset is the only revoke: nothing is revoked after a grant,
        // and no narrower, partial revoke is left over.
        expect(onTable.filter((s) => s.startsWith("revoke"))).toEqual([
          `revoke all on public.${table} from public, anon, authenticated`,
        ]);
      }
    }
  });

  it("schema.sql issues the identical ACL statements as the migrations, in the same order", () => {
    // bundles: exactly Patch 7's statements. books: exactly the LATER
    // Patch 8 rewrite (section 7), which supersedes Patch 7's for books.
    const onTable = (sql: string, table: string) =>
      catalogAclStatements(sql).filter((s) => new RegExp(`\\bon public\\.${table}\\b`).test(s));
    // PEN-2 (20261019222500): schema.sql drops the anon SELECT grant on
    // both tables (E1) and authenticated's INSERT on books (MF1: every new
    // book is inserted by the trusted writer) and on bundles (E5b, audit
    // PEN-2 r1 F1: createBundle calls create_bundle_with_membership on the
    // trusted writer), and nothing else.
    const pen2 = (list: string[]) =>
      list.filter(
        (x) =>
          !/^grant select on public\.\w+ to anon$/.test(x) &&
          !/^grant insert \(.*\) on public\.(books|bundles) to authenticated$/.test(x),
      );
    expect(onTable(schemaSql, "bundles")).toEqual(pen2(onTable(migrationSql, "bundles")));
    expect(onTable(schemaSql, "books")).toEqual(pen2(onTable(storagePathMigrationSql, "books")));
    expect(catalogAclStatements(schemaSql).some((x) => / to anon$/.test(x))).toBe(false);
    expect(catalogAclStatements(schemaSql).some((x) => /^grant insert .* on public\.(books|bundles) /.test(x))).toBe(false);
    expect(catalogAclStatements(schemaSql)).toHaveLength(
      pen2(onTable(storagePathMigrationSql, "books")).length + pen2(onTable(migrationSql, "bundles")).length,
    );
  });

  it("the migration issues no DML, no trigger, no function and no policy change", () => {
    const body = stripSqlComments(migrationSql).toLowerCase();
    expect(body).not.toMatch(/\b(insert into|update public|delete from|truncate public)\b/);
    expect(body).not.toMatch(/\bcreate\b|\balter\b|\bdrop\b|security definer/);
  });

  it("the status default stays exactly 'draft' in schema.sql, on both tables", () => {
    // BD16 P1 (migration 20261106120000): books also allows 'preorder'.
    const status = schemaSql.match(
      /status text not null default '([a-z]+)' check \(status in \('draft', 'published'(, 'preorder')?\)\)/g,
    );
    expect(status).toHaveLength(2);
    for (const declaration of status!) expect(declaration).toContain("default 'draft'");
  });
});

// ============================================================
// 2. Every legitimate path works under BOTH ACLs, and never writes a
//    protected column through the session client.
// ============================================================
describe.each<AclMode>(["pre-migration", "migrated", "storage-path-migrated", "membership-migrated"])("rollout compatibility: %s ACL", (mode) => {
  beforeEach(() => {
    aclMode = mode;
  });

  it("createBundle: a PAID draft bundle and its membership are created by ONE trusted call", async () => {
    // BUNDLE-MEMBERSHIP-AUTH-1: create_bundle_with_membership writes the
    // bundle row and its membership in one transaction; the session
    // writes neither.
    tables.bundles = [];
    tables.bundle_books = [];
    expect(await redirectOf(createBundle(bundleForm("299", "New bundle")))).toBe(
      "/dashboard/bundles?success=Paketa%20u%20krijua%20si%20draft",
    );
    expect(writes.filter((w) => w.via === "session")).toEqual([]);
    expect(catalogWrites()).toHaveLength(1);
    const [call] = catalogWrites();
    expect(call).toMatchObject({ op: "rpc", denied: false, rowsChanged: 2 });
    const { fn, args } = call.payload as { fn: string; args: Record<string, unknown> };
    expect(fn).toBe("create_bundle_with_membership");
    expect(args).not.toHaveProperty("p_status");
    expect(args).toMatchObject({ p_author_id: USER_ID, p_price_all: 299, p_book_ids: ["book-a", "book-b"] });
    expect(tables.bundles).toHaveLength(1);
    expect(tables.bundles[0]).toMatchObject({ id: args.p_bundle_id, status: "draft", price_all: 299, author_id: USER_ID });
    expect(tables.bundle_books).toEqual([
      { bundle_id: args.p_bundle_id, book_id: "book-a" },
      { bundle_id: args.p_bundle_id, book_id: "book-b" },
    ]);
    expect(mockCreateCatalogWriteClient).toHaveBeenCalledOnce();
  });

  it("unpublishBook: the catalog writer returns the book to draft", async () => {
    seed({ book: { status: "published", price_all: 0, published_at: "2026-09-01T00:00:00Z" } });
    await redirectOf(unpublishBook(BOOK_ID));
    expect(bookRow()).toMatchObject({ status: "draft", published_at: "2026-09-01T00:00:00Z" });
    // F5 (C5): the unpublish, then the best-effort pick clear (0 rows here).
    expect(catalogWrites()).toHaveLength(2);
    expect(catalogWrites()[1]).toMatchObject({ payload: { librum_choice_at: null }, rowsChanged: 0 });
  });

  it("updateBundle: details AND membership in ONE trusted update_bundle_with_membership call", async () => {
    expect(await redirectOf(updateBundle(BUNDLE_ID, bundleForm("299")))).toBe(
      "/dashboard/bundles?success=Paketa%20u%20p%C3%ABrdit%C3%ABsua",
    );
    expect(bundleRow()).toMatchObject({ title: "Bundle, edited", price_all: 299, status: "draft" });
    // No separate bundles update exists any more, on either client.
    expect(writes.filter((w) => w.table === "bundles")).toEqual([]);
    const membershipWrites = writes.filter((w) => w.table === "bundle_books");
    expect(membershipWrites.map((w) => [w.via, w.op])).toEqual([["catalog-writer", "rpc"]]);
    expect(membershipWrites[0].payload).toEqual({
      fn: "update_bundle_with_membership",
      args: {
        p_bundle_id: BUNDLE_ID,
        p_author_id: USER_ID,
        // A paid price on a draft: PAID-REPRICING-1 conditions the save on
        // the row still being a draft.
        p_expected_status: "draft",
        p_check_expected_price_all: false,
        p_expected_price_all: null,
        p_title: "Bundle, edited",
        p_description: "Two books",
        p_price_all: 299,
        p_book_ids: ["book-a", "book-b"],
      },
    });
    expect(tables.bundle_books).toEqual([
      { bundle_id: BUNDLE_ID, book_id: "book-a" },
      { bundle_id: BUNDLE_ID, book_id: "book-b" },
    ]);
  });

  it("publishBundle and unpublishBundle go through the catalog writer", async () => {
    await publishBundle(BUNDLE_ID);
    expect(bundleRow().status).toBe("published");
    await unpublishBundle(BUNDLE_ID);
    expect(bundleRow().status).toBe("draft");
    expect(catalogWrites().map((w) => w.payload)).toEqual([{ status: "published" }, { status: "draft" }]);
  });

  it("deleteSeries: the series unlink stays on the session and works", async () => {
    await deleteSeries(SERIES_ID);
    const unlink = sessionWritesTo("books").find((w) => w.op === "update")!;
    expect(unlink).toMatchObject({ denied: false });
    expect(unlink.payload).toEqual({ series_id: null, series_position: null });
    expect(bookRow()).toMatchObject({ series_id: null, series_position: null });
    expect(bookRow("book-a")).toMatchObject({ series_id: null, series_position: null });
    // Another author's book in the same series is untouched (RLS + filter).
    expect(bookRow("book-other")).toMatchObject({ series_id: SERIES_ID, series_position: 1 });
    expect(mockCreateCatalogWriteClient).not.toHaveBeenCalled();
  });

  it("no action ever writes a protected column of books or bundles through the session client", async () => {
    openPaidPublishing();
    tables.books.push({ id: "book-new-x", author_id: USER_ID, status: "draft", price_all: 0 });
    await redirectOf(unpublishBook(BOOK_ID));
    await redirectOf(updateBundle(BUNDLE_ID, bundleForm("299")));
    await redirectOf(publishBundle(BUNDLE_ID));
    await unpublishBundle(BUNDLE_ID);
    await redirectOf(createBundle(bundleForm("0", "Another bundle")));
    await deleteSeries(SERIES_ID);

    // BUNDLE-MEMBERSHIP-AUTH-1: and never writes membership through it.
    expect(sessionWritesTo("bundle_books")).toEqual([]);
    for (const w of writes) {
      expect(w.denied).toBe(false);
      if (w.via !== "session" || !OWNED_TABLES.has(w.table)) continue;
      if (w.op === "update") {
        for (const key of writtenKeys(w)) expect(["series_id", "series_position"]).toContain(key);
      }
      if (w.op === "insert") expect(writtenKeys(w)).not.toContain("status");
    }
  });
});

// ============================================================
// 3. The migrated ACL really refuses what it must (the double's
//    enforcement is not vacuous).
// ============================================================
type DirectWrite = PromiseLike<{ error: { code: string } | null }> & {
  update(payload: unknown): DirectWrite;
  insert(payload: unknown): DirectWrite;
  eq(column: string, value: unknown): DirectWrite;
};
const direct = (table: string) => sessionClient.from(table) as unknown as DirectWrite;

describe("the migrated session double enforces the parsed grants", () => {
  it.each([
    ["books", { status: "published" }],
    ["books", { price_all: 500 }],
    ["books", { published_at: "2026-09-24T00:00:00Z" }],
    ["books", { author_id: OTHER_AUTHOR }],
    ["books", { price_cents: 100 }],
    ["books", { title: "direct" }],
    ["bundles", { status: "published" }],
    ["bundles", { price_all: 500 }],
    ["bundles", { title: "direct" }],
  ])("session UPDATE on %s %j is denied", async (table, payload) => {
    const result = await direct(table).update(payload).eq("id", table === "books" ? BOOK_ID : BUNDLE_ID);
    expect(result.error?.code).toBe("42501");
  });

  it.each([
    ["books", { id: "x1", author_id: USER_ID, title: "t", status: "published", price_all: 500 }],
    ["books", { id: "x2", author_id: USER_ID, title: "t", status: "draft" }],
    ["bundles", { author_id: USER_ID, title: "t", status: "published" }],
    ["bundles", { author_id: USER_ID, title: "t", status: "draft" }],
  ])("session INSERT into %s naming status is denied: %j", async (table, payload) => {
    const result = await direct(table).insert(payload);
    expect(result.error?.code).toBe("42501");
  });
});

// ============================================================
// 4. Privileged authority is created only after authentication and
//    only once every rejecting gate has passed.
// ============================================================
describe("the catalog writer is never created on a refused request", () => {
  const refusals: Array<[string, () => void, () => Promise<unknown>]> = [
    ["unpublishBook: maintenance", maintenance, () => unpublishBook(BOOK_ID)],
    ["updateBundle: maintenance", maintenance, () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["updateBundle: recovery session", () => (recoveryActive = true), () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["updateBundle: invalid price", () => undefined, () => updateBundle(BUNDLE_ID, bundleForm("5"))],
    ["updateBundle: duplicate books", () => undefined, () => updateBundle(BUNDLE_ID, dupBundleForm())],
    ["createBundle: maintenance", maintenance, () => createBundle(bundleForm("299", "New"))],
    ["createBundle: recovery session", () => (recoveryActive = true), () => createBundle(bundleForm("299", "New"))],
    ["createBundle: signed out", () => (signedIn = false), () => createBundle(bundleForm("299", "New"))],
    ["createBundle: invalid price", () => undefined, () => createBundle(bundleForm("5", "New"))],
    ["createBundle: missing title", () => undefined, () => createBundle(bundleForm("299", "  "))],
    ["createBundle: invalid selection", () => (tables.books = tables.books.filter((b) => b.id !== "book-b")), () => createBundle(bundleForm("299", "New"))],
    ["createBundle: another author's book", () => tables.books.push({ id: "book-b2", author_id: OTHER_AUTHOR, status: "published" }), () => createBundle(otherBookBundleForm())],
    ["createBundle: unpublished book", () => (bookRow("book-b").status = "draft"), () => createBundle(bundleForm("299", "New"))],
    ["createBundle: duplicate books", () => undefined, () => createBundle(dupBundleForm())],
    ["publishBundle: maintenance", maintenance, () => publishBundle(BUNDLE_ID)],
    ["unpublishBundle: maintenance", maintenance, () => unpublishBundle(BUNDLE_ID)],
    ["unpublishBook: recovery session", () => (recoveryActive = true), () => unpublishBook(BOOK_ID)],
    ["unpublishBook: in a published bundle", () => seed({ book: { id: "book-x" }, bundle: { status: "published" } }), () => unpublishBook("book-a")],
    ["unpublishBook: another author's book", () => undefined, () => unpublishBook("book-other")],
    ["updateBundle: signed out", () => (signedIn = false), () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["updateBundle: another author's bundle", () => undefined, () => updateBundle("bundle-other", bundleForm("299"))],
    ["updateBundle: repricing refused", () => seed({ bundle: { status: "published", price_all: 0 } }), () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["updateBundle: invalid selection", () => (tables.books = tables.books.filter((b) => b.id !== "book-b")), () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["publishBundle: paid while closed", () => seed({ bundle: { price_all: 299 } }), () => publishBundle(BUNDLE_ID)],
    ["publishBundle: insufficient members", () => (tables.bundle_books = tables.bundle_books.slice(0, 1)), () => publishBundle(BUNDLE_ID)],
    ["publishBundle: recovery session", () => (recoveryActive = true), () => publishBundle(BUNDLE_ID)],
    ["unpublishBundle: signed out", () => (signedIn = false), () => unpublishBundle(BUNDLE_ID)],
    ["unpublishBundle: recovery session", () => (recoveryActive = true), () => unpublishBundle(BUNDLE_ID)],
  ];

  it.each(refusals)("%s", async (_label, arrange, act) => {
    arrange();
    // A refusal may redirect or (unpublishBundle under maintenance) throw.
    await act().catch(() => undefined);
    expect(mockCreateCatalogWriteClient).not.toHaveBeenCalled();
    expect(catalogWrites()).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["unpublishBook", () => unpublishBook(BOOK_ID)],
    ["updateBundle", () => updateBundle(BUNDLE_ID, bundleForm("299"))],
    ["createBundle", () => createBundle(bundleForm("299", "New"))],
    ["publishBundle", () => publishBundle(BUNDLE_ID)],
    ["unpublishBundle", () => unpublishBundle(BUNDLE_ID)],
  ])("%s authenticates on the session before creating the catalog writer, and writes once", async (_label, act) => {
    await redirectOf(act());
    const auth = events.indexOf("session:getUser");
    const created = events.indexOf("createCatalogWriteClient");
    expect(auth).toBeGreaterThanOrEqual(0);
    expect(created).toBeGreaterThan(auth);
    expect(events.filter((e) => e === "createCatalogWriteClient")).toHaveLength(1);
    // Every upload the action makes happens before privileged authority exists.
    for (const [i, e] of events.entries()) if (e.startsWith("upload:")) expect(i).toBeLessThan(created);
  });
});

// ============================================================
// 5. Every privileged write is scoped by id AND author_id, keeps the
//    Patch 6 compare-and-set, and proves exactly one row.
// ============================================================
describe("privileged writes stay narrow", () => {
  it("every catalog-writer write filters by the row id and the caller's author_id", async () => {
    openPaidPublishing();
    // BD15 cleanup: the book's own publish write is pinned in
    // pricing-send.test.ts; here the book starts live.
    bookRow().status = "published";
    await redirectOf(unpublishBook(BOOK_ID));
    await redirectOf(updateBundle(BUNDLE_ID, bundleForm("299")));
    await redirectOf(publishBundle(BUNDLE_ID));
    await unpublishBundle(BUNDLE_ID);

    await redirectOf(createBundle(bundleForm("0", "New")));

    // F5 (C5): unpublishBook adds its pick clear.
    expect(catalogWrites()).toHaveLength(6);
    for (const w of catalogWrites()) {
      if (w.op === "rpc") {
        // BUNDLE-MEMBERSHIP-AUTH-1: the membership writers are bound to
        // the authenticated author and to the exact bundle -- the owned
        // bundle for an edit, a server-generated id for a create.
        const { fn, args } = w.payload as { fn: string; args: MembershipArgs };
        expect(args.p_author_id).toBe(USER_ID);
        if (fn === "update_bundle_with_membership") expect(args.p_bundle_id).toBe(BUNDLE_ID);
        else expect(args.p_bundle_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        continue;
      }
      const id = w.table === "books" ? BOOK_ID : BUNDLE_ID;
      expect(w.filters).toContainEqual({ kind: "eq", column: "id", value: id });
      expect(w.filters).toContainEqual({ kind: "eq", column: "author_id", value: USER_ID });
      expect(w.op).toBe("update");
    }
  });

  // BD15 cleanup: the book publish's own compare-and-set is pinned in
  // pricing-send.test.ts (saveBookPricing's Send).
  it("the bundle publish write compare-and-sets on BOTH the status and price_all it read", async () => {
    seed({ book: { price_all: 0 }, bundle: { price_all: 0 } });
    await redirectOf(publishBundle(BUNDLE_ID));
    const statusWrites = catalogWrites().filter((w) => Object.prototype.hasOwnProperty.call(w.payload, "status"));
    expect(statusWrites).toHaveLength(1);
    for (const w of statusWrites) {
      expect(w.filters).toContainEqual({ kind: "eq", column: "status", value: "draft" });
      expect(w.filters).toContainEqual({ kind: "eq", column: "price_all", value: 0 });
    }
  });

  it("a same-price edit of a published paid bundle compare-and-sets on status and price_all", async () => {
    seed({ book: { status: "published", price_all: 199 }, bundle: { status: "published", price_all: 299 } });
    await redirectOf(updateBundle(BUNDLE_ID, bundleForm("299")));
    // No direct row update: the bundle's write is the one RPC below.
    expect(catalogWrites().filter((x) => x.op === "update")).toEqual([]);
    // The bundle's compare-and-set travels into the one transaction.
    const [save] = catalogWrites().filter((x) => x.op === "rpc");
    expect((save.payload as { args: MembershipArgs }).args).toMatchObject({
      p_expected_status: "published",
      p_check_expected_price_all: true,
      p_expected_price_all: 299,
    });
    expect(bundleRow()).toMatchObject({ status: "published", price_all: 299, title: "Bundle, edited" });
  });

  it("the privileged write cannot touch another author's row even though it bypasses RLS", async () => {
    // The ownership read fails first, so no write exists at all; and a
    // write that did run could not match: author_id is in its filter.
    await redirectOf(updateBundle("bundle-other", bundleForm("0")));
    expect(bookRow("book-other")).toMatchObject({ status: "draft" });
    expect(bundleRow("bundle-other")).toMatchObject({ title: "Other" });
    expect(catalogWrites()).toEqual([]);
  });

  it.each([0, 2])("unpublishBook: a %i-row result fails closed", async (count) => {
    seed({ book: { status: "published" } });
    forcedCatalogWriterRowCount = count;
    expect(await redirectOf(unpublishBook(BOOK_ID))).toBe("/dashboard?error=Ky%20lib%C3%ABr%20nuk%20mund%20t%C3%AB%20hiqet%20nga%20publikimi%20tani");
  });

  it("updateBundle: a refused compare-and-set (LB409) fails closed with the changed message", async () => {
    const membersBefore = tables.bundle_books.map((r) => ({ ...r }));
    const rowBefore = { ...bundleRow() };
    forcedRpcResult = { data: null, error: { code: "LB409", message: "bundle update: the bundle changed since it was read" } };
    expect(await redirectOf(updateBundle(BUNDLE_ID, bundleForm("299")))).toBe(
      `/dashboard/bundles/${BUNDLE_ID}/edit?error=${encodeURIComponent(
        "Ky titull ndryshoi ndërsa po e redaktonit, ndaj nuk u ruajt asgjë. Rifreskoni faqen dhe provoni përsëri.",
      )}`,
    );
    expect(tables.bundle_books).toEqual(membersBefore);
    expect(bundleRow()).toEqual(rowBefore);
  });

  it.each([0, 2])("publishBundle: a %i-row result is not reported as published", async (count) => {
    forcedCatalogWriterRowCount = count;
    expect(await redirectOf(publishBundle(BUNDLE_ID))).toBe("/dashboard/bundles");
  });

  it.each([0, 2])("unpublishBundle: a %i-row result fails closed", async (count) => {
    seed({ bundle: { status: "published" } });
    forcedCatalogWriterRowCount = count;
    expect(await redirectOf(unpublishBundle(BUNDLE_ID))).toMatch(/^\/dashboard\/bundles\?error=/);
  });
});

// ============================================================
// 6. The privileged client can never reach browser code.
// ============================================================
describe("the privileged client stays server-only", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return sourceFiles(full);
      return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
    });
  }

  it("catalog-write-client imports server-only and nothing but the admin factory", () => {
    const source = readFileSync(path.join(REPO_ROOT, "src/lib/catalog-write-client.ts"), "utf8");
    expect(source).toMatch(/^import "server-only";/);
    expect(source.match(/^import .*$/gm)).toEqual([
      'import "server-only";',
      'import { createAdminClient } from "@/lib/supabase/admin";',
    ]);
  });

  it("no client component imports the catalog writer or the admin client", () => {
    const offenders = sourceFiles(path.join(REPO_ROOT, "src")).filter((file) => {
      const source = readFileSync(file, "utf8");
      const isClientModule = /^\s*["']use client["']/.test(source);
      return (
        isClientModule &&
        /from\s+["']@\/lib\/(catalog-write-client|supabase\/admin)["']/.test(source)
      );
    });
    expect(offenders).toEqual([]);
  });

  it("the catalog writer is used only by the dashboard action modules", () => {
    const users = sourceFiles(path.join(REPO_ROOT, "src"))
      .filter((file) => /from\s+["']@\/lib\/catalog-write-client["']/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(REPO_ROOT, file))
      .sort();
    expect(users).toEqual([
      "src/app/(public)/dashboard/books/actions.ts",
      // BD15 P2: the new editor's Details save (draft insert/update).
      "src/app/(public)/dashboard/books/editor-actions.ts",
      "src/app/(public)/dashboard/bundles/actions.ts",
      // BD15 P6: the Dashboard bookshelf reads the waiting changes of the
      // author's own live books (ids from its own-session read), after auth.
      "src/app/(public)/dashboard/page.tsx",
      // BD15 P5b-2: the editor page reads a live book's waiting changes
      // (book_pending_changes is service_role only) after the own-book
      // read. (P5b-3a: the old edit page that did the same is retired.)
      // PUB build 1: that page's body moved here unchanged (shared with
      // Admin's Librum editor).
      "src/components/book-editor-view.tsx",
      // BD15 P3: the staff-only "AI used" answer (book_ai_disclosures has
      // no authenticated grant); a server-only module, called by the
      // Content save and the editor page only after the own-draft check.
      "src/lib/book-ai-disclosure.ts",
      // BD15 P5b-2: a type import only (the caller passes the writer).
      "src/lib/book-pending-changes.ts",
      // BD16 P2: a type import only (the caller passes the writer).
      "src/lib/preorders.ts",
    ]);
  });
});

// ============================================================
// 7. CATALOG-STORAGE-PATH-AUTH-1 (Patch 8): a stored-object path is
//    never the author's to choose. authenticated may no longer INSERT
//    books.file_path or books.cover_path. BD15 cleanup: createBook is
//    gone; saveBookDetails inserts a new draft through the trusted
//    writer with no path at all, and saveBookContent writes the paths
//    the server derived (book-storage-mutation-authorization.test.ts).
// ============================================================
const STORAGE_PATH_COLUMNS = ["cover_path", "file_path"];

describe("Patch 8: the migration narrows books INSERT by exactly the two path columns", () => {
  const STORAGE_PATH_EXPECTED_BOOK_INSERT = EXPECTED_GRANTS.books.insert.filter(
    (c) => !STORAGE_PATH_COLUMNS.includes(c),
  );

  it("books INSERT is Patch 7's list minus cover_path and file_path; UPDATE is unchanged", () => {
    const grants = parseAuthenticatedColumnGrants(storagePathMigrationSql);
    expect([...grants.books.insert].sort()).toEqual([...STORAGE_PATH_EXPECTED_BOOK_INSERT].sort());
    expect(grants.books.insert).toHaveLength(15);
    expect(grants.books.update).toEqual(["series_id", "series_position"]);
    for (const sql of [storagePathMigrationSql, schemaSql]) {
      const parsed = parseAuthenticatedColumnGrants(sql);
      for (const column of [...STORAGE_PATH_COLUMNS, "status", "published_at", "price_cents"]) {
        expect(parsed.books.insert).not.toContain(column);
        expect(parsed.books.update).not.toContain(column);
      }
    }
  });

  it("rewrites the books ACL from a reset, the same shape as Patch 7, and touches no other table", () => {
    const statements = catalogAclStatements(storagePathMigrationSql);
    expect(statements).toEqual([
      "revoke all on public.books from public, anon, authenticated",
      "grant select on public.books to anon",
      "grant select, delete on public.books to authenticated",
      "grant insert ( id, author_id, title, subtitle, description, keywords, isbn, language, " +
        "publisher, edition, original_publication_date, genre, series_id, series_position, price_all ) " +
        "on public.books to authenticated",
      "grant update (series_id, series_position) on public.books to authenticated",
    ]);
    // Nothing but those five statements: no other table, no DML, no DDL.
    const body = stripSqlComments(storagePathMigrationSql)
      .split(";")
      .map((x) => x.replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    expect(body).toEqual(statements);
  });

  it("adds no constraint, trigger, function, policy or data rewrite", () => {
    const body = stripSqlComments(storagePathMigrationSql).toLowerCase();
    expect(body).not.toMatch(/\b(insert into|update public|delete from|truncate)\b/);
    expect(body).not.toMatch(/\bcreate\b|\balter\b|\bdrop\b|\bcheck\b|\bpolicy\b|security definer/);
  });

  it("the session double really refuses a path column under the Patch 8 ACL, and only under it", async () => {
    const payload = (extra: Row) => ({ id: "x9", author_id: USER_ID, title: "t", ...extra });
    aclMode = "storage-path-migrated";
    for (const extra of [
      { file_path: null },
      { cover_path: null },
      { file_path: `${USER_ID}/x9.epub` },
      { cover_path: `${USER_ID}/x9-cover.png` },
      { file_path: `${OTHER_AUTHOR}/book-other.epub` },
      { file_path: `${USER_ID}/x9.epub`, cover_path: `${USER_ID}/x9-cover.png` },
    ]) {
      expect((await direct("books").insert(payload(extra))).error?.code).toBe("42501");
    }
    expect((await direct("books").insert(payload({ price_all: 199 }))).error).toBeNull();
    aclMode = "migrated";
    expect((await direct("books").insert(payload({ id: "x10", file_path: `${USER_ID}/x10.epub` }))).error).toBeNull();
  });
});

describe("Patch 8: book edits and replacement uploads stay protected", () => {

  it("authenticated can still not UPDATE either path directly under the Patch 8 ACL", async () => {
    aclMode = "storage-path-migrated";
    for (const payload of [{ file_path: `${OTHER_AUTHOR}/x.epub` }, { cover_path: `${OTHER_AUTHOR}/x.png` }, { file_path: null }]) {
      expect((await direct("books").update(payload).eq("id", BOOK_ID)).error?.code).toBe("42501");
    }
  });
});

describe("Patch 8: the trusted insert is the only one, and stays in saveBookDetails", () => {
  it("exactly one catalog-writer books insert exists in application code, in saveBookDetails", () => {
    const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");
    const books = read("src/app/(public)/dashboard/books/actions.ts");
    const editor = read("src/app/(public)/dashboard/books/editor-actions.ts");
    const bundles = read("src/app/(public)/dashboard/bundles/actions.ts");
    const insert = /catalogWriter\s*\.from\("books"\)\s*\.insert\(/g;
    expect(books.match(insert)).toBeNull();
    expect(editor.match(insert)).toHaveLength(1);
    expect(bundles).not.toMatch(/catalogWriter[\s\S]{0,40}\.insert\(/);
    for (const source of [books, editor]) expect(source).not.toMatch(/supabase\s*\.from\("books"\)\s*\.insert\(/);
    // PUB build 1: the body is saveBookDetailsAs (author and Librum).
    const start = editor.indexOf("async function saveBookDetailsAs(");
    expect(start).toBeGreaterThan(-1);
    const body = editor.slice(start, editor.indexOf("\nexport ", start + 1));
    expect(body).toMatch(insert);
    // The identity comes from the server only: a fresh id and the session's user.
    expect(body).toMatch(/savedId = randomUUID\(\);/);
    expect(body).toMatch(/\.insert\(\{\s*id: savedId,\s*author_id: user\.id,\s*\.\.\.row,/);
  });
});

// ============================================================
// F5 (C5, Renato 10:25Z): an unpublished book stops being Librum's
// choice and never gets the pick back by itself. The clear reuses the
// action's own catalog writer, is scoped to the caller's own book, and
// is best effort: it never turns a successful unpublish or publish into
// a failure.
// ============================================================
describe("F5: the Librum's choice pick is cleared on unpublish and on a real publish", () => {
  const PICKED_AT = "2026-10-18T09:00:00Z";
  const pickClears = () => catalogWrites().filter((w) => writtenKeys(w).includes("librum_choice_at"));

  beforeEach(async () => {
    const { resetSchemaFeatureOffLogForTests } = await import("@/lib/schema-feature-off");
    resetSchemaFeatureOffLogForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("unpublishing the picked book clears its pick: exact payload and the three filters", async () => {
    seed({ book: { status: "published", librum_choice_at: PICKED_AT } });
    await redirectOf(unpublishBook(BOOK_ID));
    expect(bookRow()).toMatchObject({ status: "draft", librum_choice_at: null });
    const [clear] = pickClears();
    expect(clear.payload).toEqual({ librum_choice_at: null });
    expect(clear.filters).toEqual([
      { kind: "eq", column: "id", value: BOOK_ID },
      { kind: "eq", column: "author_id", value: USER_ID },
      { kind: "notNull", column: "librum_choice_at" },
    ]);
    expect(clear.rowsChanged).toBe(1);
    // Same writer as the unpublish; no second privileged client.
    expect(events.filter((e) => e === "createCatalogWriteClient")).toHaveLength(1);
  });

  it("unpublishing another book leaves the pick where it is", async () => {
    seed({ book: { status: "published" } });
    tables.books.push({ id: "book-picked", author_id: USER_ID, status: "published", price_all: 0, librum_choice_at: PICKED_AT });
    await redirectOf(unpublishBook(BOOK_ID));
    expect(bookRow("book-picked").librum_choice_at).toBe(PICKED_AT);
    expect(pickClears()).toHaveLength(1);
    expect(pickClears()[0].rowsChanged).toBe(0);
  });

  it("a refused unpublish clears nothing", async () => {
    seed({ book: { id: "book-x", status: "published" }, bundle: { status: "published" } });
    bookRow("book-a").librum_choice_at = PICKED_AT;
    expect(await redirectOf(unpublishBook("book-a"))).toContain("/dashboard?error=");
    expect(bookRow("book-a")).toMatchObject({ status: "published", librum_choice_at: PICKED_AT });
    expect(pickClears()).toEqual([]);
  });

  it("an unpublish that changed no row clears nothing", async () => {
    seed({ book: { status: "published", librum_choice_at: PICKED_AT } });
    forcedCatalogWriterRowCount = 0;
    expect(await redirectOf(unpublishBook(BOOK_ID))).toBe("/dashboard?error=Ky%20lib%C3%ABr%20nuk%20mund%20t%C3%AB%20hiqet%20nga%20publikimi%20tani");
    expect(pickClears()).toEqual([]);
  });

  it.each<[string, { code: string; message: string } | "throw"]>([
    ["a database error", { code: "08006", message: "connection" }],
    ["a thrown error", "throw"],
  ])("%s on the clear keeps the successful unpublish and is logged", async (_label, failure) => {
    seed({ book: { status: "published", librum_choice_at: PICKED_AT } });
    forcedPickClearError = failure;
    expect(await redirectOf(unpublishBook(BOOK_ID))).toBe(UNPUBLISHED_TARGET);
    expect(bookRow().status).toBe("draft");
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it.each(["42703", "PGRST204"])("before the migration (%s) the unpublish still succeeds and warns exactly once", async (code) => {
    seed({ book: { status: "published" } });
    forcedPickClearError = { code, message: "missing" };
    expect(await redirectOf(unpublishBook(BOOK_ID))).toBe(UNPUBLISHED_TARGET);
    bookRow().status = "published";
    forcedPickClearError = { code, message: "missing" };
    expect(await redirectOf(unpublishBook(BOOK_ID))).toBe(UNPUBLISHED_TARGET);
    expect(bookRow().status).toBe("draft");
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
  });
});

// ============================================================
// BD15 P2: a draft may now have no manuscript or cover (the new editor
// saves Details first), and a published book's title and pen name are
// locked (N1, migration 20261103200000).
// ============================================================
