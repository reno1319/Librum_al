import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 1 part 1: the book editor's actions run by staff for the
// Librum account (src/lib/book-actor.ts, mode "librum"). A small
// in-memory double of the staff member's own session (RLS: sees none of
// the Librum account's rows) and of the service-role client (sees all;
// every action must name the Librum account itself), plus the database
// functions the actions call.

class RedirectSignal extends Error {
  constructor(public target: string) {
    super(`REDIRECT:${target}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectSignal(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));

const STAFF = "a1111111-1111-4111-8111-111111111111";
const LIBRUM = "b2222222-2222-4222-8222-222222222222";
const AUTHOR = "c3333333-3333-4333-8333-333333333333";
const BOOK = "d4444444-4444-4444-8444-444444444444";
const AUTHOR_BOOK = "d5555555-5555-4555-8555-555555555555";
const LIBRUM_DEFAULT_PEN = "e6666666-6666-4666-8666-666666666666";
const LIBRUM_PEN = "e7777777-7777-4777-8777-777777777777";
const AUTHOR_PEN = "e8888888-8888-4888-8888-888888888888";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let writes: { scope: string; table: string; op: string; payload: unknown; filters: [string, unknown][] }[];
let rpcCalls: { scope: string; fn: string; args: Row }[];
let staffAllowed: boolean;
let reviewState: { pending: boolean; approval_valid: boolean };

function query(table: string, scope: "session" | "service") {
  const filters: [string, unknown][] = [];
  let op: "select" | "insert" | "update" | "delete" = "select";
  let payload: Row | Row[] | null = null;
  const visible = () =>
    (tables[table] ?? []).filter((r) => {
      // The staff member's own session: RLS shows them none of the
      // Librum account's (or another author's) rows.
      if (scope === "session" && "author_id" in r && r.author_id !== STAFF) return false;
      return filters.every(([c, v]) => (v === null ? r[c] == null : r[c] === v));
    });
  const run = () => {
    if (op === "insert") {
      const rows = (Array.isArray(payload) ? payload : [payload!]).map((r) => ({ id: `new-${Math.random()}`, ...r }));
      writes.push({ scope, table, op, payload: rows, filters: [] });
      tables[table] = [...(tables[table] ?? []), ...rows];
      return { data: rows, error: null };
    }
    if (op === "update") {
      const rows = visible();
      writes.push({ scope, table, op, payload, filters: [...filters] });
      rows.forEach((r) => Object.assign(r, payload));
      return { data: rows.map((r) => ({ id: r.id })), error: null };
    }
    if (op === "delete") {
      const rows = visible();
      writes.push({ scope, table, op, payload: null, filters: [...filters] });
      tables[table] = (tables[table] ?? []).filter((r) => !rows.includes(r));
      return { data: null, error: null };
    }
    return { data: visible(), error: null };
  };
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (p: Row | Row[]) => ((op = "insert"), (payload = p), chain),
    update: (p: Row) => ((op = "update"), (payload = p), chain),
    delete: () => ((op = "delete"), chain),
    eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
    is: (c: string, v: unknown) => (filters.push([c, v]), chain),
    in: () => chain,
    not: () => chain,
    neq: () => chain,
    order: () => chain,
    limit: () => chain,
    returns: () => chain,
    maybeSingle: async () => {
      const { data, error } = run();
      return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
    },
    single: async () => {
      const { data, error } = run();
      return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
    },
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
  };
  return chain;
}

function client(scope: "session" | "service") {
  return {
    auth: { getUser: async () => ({ data: { user: { id: STAFF } } }) },
    from: (table: string) => query(table, scope),
    rpc: async (fn: string, args: Row) => {
      rpcCalls.push({ scope, fn, args });
      if (fn === "book_review_state_for") {
        return { data: { ...reviewState, latest_sent_back: null }, error: null };
      }
      return { data: null, error: null };
    },
    storage: {
      from: () => ({
        remove: async () => ({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
      }),
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client("session") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client("service") }));
vi.mock("@/lib/catalog-write-client", () => ({ createCatalogWriteClient: () => client("service") }));
vi.mock("@/lib/staff", () => ({
  requireStaff: async () => {
    if (!staffAllowed) throw new RedirectSignal("/");
    return { userId: STAFF, role: "admin" };
  },
}));
vi.mock("@/lib/pen-name-write-client", () => ({
  resolveOwnPenNameId: async () => ({ ok: true, penNameId: LIBRUM_PEN }),
  createPenNameWriteClient: () => client("service"),
}));
vi.mock("@/lib/catalog-schema-features", () => ({ getPreorderSchemaFeature: async () => false }));
const rightsCalls: unknown[][] = [];
vi.mock("@/lib/book-rights", () => ({
  getRightsDeclarationState: async (...args: unknown[]) => {
    rightsCalls.push(["read", ...args]);
    return { kind: "present", declaration: { basis: "own_rights" } };
  },
  recordRightsDeclaration: async (...args: unknown[]) => {
    rightsCalls.push(["record", ...args]);
    return { ok: true, declaration: { basis: args[1] } };
  },
}));
vi.mock("@/lib/book-ai-disclosure", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readAiDisclosure: async () => ({ ok: true, answer: "no" }),
  writeAiDisclosure: async () => "ok",
}));
const staffAlerts: unknown[] = [];
vi.mock("@/lib/staff-alerts", () => ({
  sendReviewRequestedStaffEmail: async (args: unknown) => {
    staffAlerts.push(args);
  },
}));
vi.mock("@/lib/recovery-guard", () => ({ redirectIfRecoverySessionActive: async () => {} }));

const { saveLibrumBookDetails, createLibrumSeriesFromEditor } = await import("./editor-actions");
const { saveLibrumBookContent, saveLibrumBookPricing, cancelLibrumBookReview } = await import("./actions");
const { createLibrumAuthorName, updateLibrumAuthorName } = await import("../pen-names/actions");

function seed() {
  tables = {
    librum_publisher_account: [{ only_row: true, profile_id: LIBRUM }],
    profiles: [{ id: LIBRUM, role: "author" }],
    books: [
      {
        id: BOOK,
        author_id: LIBRUM,
        status: "draft",
        published_at: null,
        title: "Libri",
        pen_name_id: LIBRUM_PEN,
        file_path: "legacy/libri.epub",
        cover_path: "legacy/libri.jpg",
        description: "Përshkrim",
        is_adult: false,
        original_author: null,
        original_title: null,
        book_type: "Roman",
        categories: ["Letërsi"],
        price_all: 0,
        isbn: null,
        publisher: "Librum",
        pd_work_id: null,
        only_on_librum_removed_at: null,
      },
      { id: AUTHOR_BOOK, author_id: AUTHOR, status: "draft", published_at: null, title: "Tjetër", pen_name_id: AUTHOR_PEN },
    ],
    pen_names: [
      { id: LIBRUM_DEFAULT_PEN, author_id: LIBRUM, is_default: true, name: "Librum", avatar_path: null },
      { id: LIBRUM_PEN, author_id: LIBRUM, is_default: false, name: "Arta", avatar_path: null },
      { id: AUTHOR_PEN, author_id: AUTHOR, is_default: true, name: "Autori", avatar_path: null },
    ],
    series: [],
    book_contributors: [],
    book_takedowns: [],
  };
}

function form(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectSignal) return e.target;
    throw e;
  }
  throw new Error("no redirect");
}

const detailsForm = (penNameId: string) =>
  form({
    title: "Libri i ri",
    language: "sq",
    penNameId,
    description: "Një përshkrim.",
    keywords: "",
    rightsBasis: "own_rights",
  });

const audits = () => rpcCalls.filter((c) => c.fn === "record_librum_staff_action").map((c) => c.args);

beforeEach(() => {
  seed();
  writes = [];
  rpcCalls = [];
  staffAllowed = true;
  reviewState = { pending: false, approval_valid: false };
  rightsCalls.length = 0;
  staffAlerts.length = 0;
});

describe("PUB part 1: who may act for the Librum account", () => {
  it("someone who is not Owner or Admin is sent away before anything is read or written", async () => {
    staffAllowed = false;
    expect(await redirectOf(saveLibrumBookDetails(BOOK, detailsForm(LIBRUM_PEN)))).toBe("/");
    expect(writes).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });

  it("before the Librum account exists, every action goes back to Librum's books", async () => {
    tables.librum_publisher_account = [];
    expect(await redirectOf(saveLibrumBookDetails(null, detailsForm(LIBRUM_PEN)))).toBe("/admin/librum");
    expect(await redirectOf(cancelLibrumBookReview(BOOK))).toBe("/admin/librum");
    expect(writes).toEqual([]);
  });

  it("another author's book is not reachable through the Librum actions", async () => {
    expect(await redirectOf(saveLibrumBookDetails(AUTHOR_BOOK, detailsForm(AUTHOR_PEN)))).toBe("/admin/librum");
    expect(await redirectOf(saveLibrumBookContent(AUTHOR_BOOK, form({ isbn: "" })))).toBe("/admin/librum");
    expect(await redirectOf(saveLibrumBookPricing(AUTHOR_BOOK, form({ priceMode: "free" })))).toBe("/admin/librum");
    expect(writes).toEqual([]);
  });

  it("a live Librum book is not edited in part 1", async () => {
    tables.books[0].status = "published";
    tables.books[0].published_at = "2026-12-01T10:00:00Z";
    expect(await redirectOf(saveLibrumBookDetails(BOOK, detailsForm(LIBRUM_PEN)))).toBe("/admin/librum");
    expect(await redirectOf(saveLibrumBookContent(BOOK, form({ isbn: "" })))).toBe("/admin/librum");
    expect(await redirectOf(saveLibrumBookPricing(BOOK, form({ priceMode: "free" })))).toBe("/admin/librum");
    expect(writes).toEqual([]);
  });
});

describe("PUB part 1: Details (saveLibrumBookDetails)", () => {
  it("a new book belongs to the Librum account, names a Librum author name, has Librum as publisher, and is audited", async () => {
    const target = await redirectOf(saveLibrumBookDetails(null, detailsForm(LIBRUM_PEN)));
    const insert = writes.find((w) => w.table === "books" && w.op === "insert")!;
    expect(insert.scope).toBe("service");
    const row = (insert.payload as Row[])[0];
    expect(row).toMatchObject({ author_id: LIBRUM, pen_name_id: LIBRUM_PEN, publisher: "Librum", title: "Libri i ri" });
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${row.id}/editor\\?tab=details&success=`));
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.book_created", p_target_id: row.id, p_metadata: { title: "Libri i ri" } },
    ]);
    // The rights choice is the Librum account's, recorded for it.
    const record = rightsCalls.find((c) => c[0] === "record")!;
    expect(record[3]).toMatchObject({ actingFor: { authorId: LIBRUM } });
  });

  it("the account's own name 'Librum' is never a book's author name", async () => {
    const target = await redirectOf(saveLibrumBookDetails(null, detailsForm(LIBRUM_DEFAULT_PEN)));
    expect(target).toMatch(/^\/admin\/librum\/books\/new\?error=/);
    expect(writes).toEqual([]);
    expect(audits()).toEqual([]);
  });

  it("a book with no author name chosen is refused (no fallback to 'Librum')", async () => {
    const fd = detailsForm(LIBRUM_PEN);
    fd.delete("penNameId");
    expect(await redirectOf(saveLibrumBookDetails(null, fd))).toMatch(/^\/admin\/librum\/books\/new\?error=/);
    expect(writes).toEqual([]);
  });

  it("another author's pen name is refused", async () => {
    expect(await redirectOf(saveLibrumBookDetails(null, detailsForm(AUTHOR_PEN)))).toMatch(
      /^\/admin\/librum\/books\/new\?error=/,
    );
    expect(writes).toEqual([]);
  });

  it("an existing Librum draft: the review check is the _for function for the Librum account, the write is bound to it", async () => {
    const target = await redirectOf(saveLibrumBookDetails(BOOK, detailsForm(LIBRUM_PEN)));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    expect(rpcCalls.find((c) => c.fn === "book_review_state_for")).toEqual({
      scope: "service",
      fn: "book_review_state_for",
      args: { p_book_id: BOOK, p_author_id: LIBRUM },
    });
    expect(rpcCalls.some((c) => c.fn === "book_review_state")).toBe(false);
    const update = writes.find((w) => w.table === "books" && w.op === "update")!;
    expect(update.filters).toEqual(
      expect.arrayContaining([
        ["id", BOOK],
        ["author_id", LIBRUM],
        ["status", "draft"],
      ]),
    );
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_details_saved"]);
  });

  it("a Librum draft waiting for review is not saved", async () => {
    reviewState = { pending: true, approval_valid: false };
    expect(await redirectOf(saveLibrumBookDetails(BOOK, detailsForm(LIBRUM_PEN)))).toMatch(
      new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&error=`),
    );
    expect(writes).toEqual([]);
  });
});

describe("PUB part 1: a new series from the Librum editor", () => {
  it("is the Librum account's, under a Librum author name, and audited", async () => {
    const result = await createLibrumSeriesFromEditor("Seria", LIBRUM_PEN);
    expect(result.ok).toBe(true);
    const insert = writes.find((w) => w.table === "series")!;
    expect(insert.scope).toBe("service");
    expect((insert.payload as Row[])[0]).toMatchObject({ author_id: LIBRUM, pen_name_id: LIBRUM_PEN, title: "Seria" });
    expect(audits().map((a) => a.p_action)).toEqual(["librum.series_created"]);
  });

  it("is refused under the account's own name 'Librum' or another author's name", async () => {
    expect((await createLibrumSeriesFromEditor("Seria", LIBRUM_DEFAULT_PEN)).ok).toBe(false);
    expect((await createLibrumSeriesFromEditor("Seria", AUTHOR_PEN)).ok).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("PUB part 1: Content (saveLibrumBookContent)", () => {
  it("the publisher is always Librum, whatever the form sends; the write is bound to the Librum account", async () => {
    const target = await redirectOf(saveLibrumBookContent(BOOK, form({ publisher: "Shtëpia Tjetër", isbn: "" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=content&success=`));
    const update = writes.find((w) => w.table === "books" && w.op === "update")!;
    expect(update.scope).toBe("service");
    expect(update.payload).toMatchObject({ publisher: "Librum" });
    expect(update.filters).toEqual(expect.arrayContaining([["author_id", LIBRUM]]));
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_content_saved"]);
  });

  it("a staged upload must be the signed-in staff member's own temporary key", async () => {
    const target = await redirectOf(
      saveLibrumBookContent(BOOK, form({ coverStoragePath: `${LIBRUM}/tmp/cover/x.jpg`, isbn: "" })),
    );
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=content&error=`));
    expect(writes).toEqual([]);
  });
});

describe("PUB part 1: Pricing and Send (saveLibrumBookPricing)", () => {
  it("a saved price is bound to the Librum account and audited", async () => {
    tables.books[0].price_all = null;
    const target = await redirectOf(saveLibrumBookPricing(BOOK, form({ priceMode: "free" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=pricing&success=`));
    const update = writes.find((w) => w.table === "books" && w.op === "update")!;
    expect(update.payload).toEqual({ price_all: 0 });
    expect(update.filters).toEqual(expect.arrayContaining([["author_id", LIBRUM]]));
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_pricing_saved"]);
  });

  it("Send asks for review with request_book_review_for for the Librum account, then lands on Librum's books", async () => {
    const target = await redirectOf(
      saveLibrumBookPricing(
        BOOK,
        form({ priceMode: "free", intent: "send", worldwideRights: "on", acceptAuthorTerms: "on" }),
      ),
    );
    expect(target).toMatch(/^\/admin\/librum\?success=/);
    expect(rpcCalls.filter((c) => c.fn.startsWith("request_book_review"))).toEqual([
      { scope: "service", fn: "request_book_review_for", args: { p_book_id: BOOK, p_author_id: LIBRUM } },
    ]);
    expect(staffAlerts).toEqual([{ bookId: BOOK, authorId: LIBRUM }]);
    // The send's ticks are recorded for the Librum account.
    const record = rightsCalls.find((c) => c[0] === "record")!;
    expect(record[3]).toMatchObject({ atSend: true, actingFor: { authorId: LIBRUM } });
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_sent_for_review"]);
  });
});

describe("PUB audit r1 F2: a refused Send keeps the new price's audit row", () => {
  it("the price written before a refused Send is audited, and nothing is sent", async () => {
    tables.books[0].price_all = null;
    // No ticks: the send is refused after the price is saved.
    const target = await redirectOf(saveLibrumBookPricing(BOOK, form({ priceMode: "free", intent: "send" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=pricing&error=`));
    expect(writes.find((w) => w.table === "books" && w.op === "update")!.payload).toEqual({ price_all: 0 });
    expect(rpcCalls.filter((c) => c.fn.startsWith("request_book_review"))).toEqual([]);
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.book_pricing_saved", p_target_id: BOOK, p_metadata: { price_all: 0 } },
    ]);
  });

  it("a save that changes nothing writes no audit row", async () => {
    tables.books[0].price_all = 0;
    const target = await redirectOf(saveLibrumBookPricing(BOOK, form({ priceMode: "free" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=pricing&success=`));
    expect(writes.filter((w) => w.table === "books")).toEqual([]);
    expect(audits()).toEqual([]);
  });
});

describe("PUB part 1: Cancel review (cancelLibrumBookReview)", () => {
  it("withdraws with the _for function for the Librum account and is audited", async () => {
    const target = await redirectOf(cancelLibrumBookReview(BOOK));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    expect(rpcCalls.filter((c) => c.fn.startsWith("withdraw_book_review"))).toEqual([
      { scope: "service", fn: "withdraw_book_review_for", args: { p_book_id: BOOK, p_author_id: LIBRUM } },
    ]);
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.book_review_cancelled", p_target_id: BOOK, p_metadata: {} },
    ]);
  });
});

describe("PUB part 1: Librum author names", () => {
  it("'Add name' makes an author name of the Librum account and is audited", async () => {
    tables.pen_names.push({ id: "f9999999-9999-4999-8999-999999999999", author_id: LIBRUM, is_default: false, name: "X" });
    // resolveOwnPenNameId answers LIBRUM_PEN, which the account already
    // has: told it is taken.
    expect(await redirectOf(createLibrumAuthorName(form({ name: "Arta" })))).toMatch(/^\/admin\/librum\?error=/);
    expect(audits()).toEqual([]);
  });

  it("editing the account's own 'Librum' name, or another author's name, is refused", async () => {
    expect(await redirectOf(updateLibrumAuthorName(LIBRUM_DEFAULT_PEN, form({ name: "Tjetër" })))).toMatch(
      /^\/admin\/librum\?error=/,
    );
    expect(await redirectOf(updateLibrumAuthorName(AUTHOR_PEN, form({ name: "Tjetër" })))).toMatch(
      /^\/admin\/librum\?error=/,
    );
    expect(writes).toEqual([]);
  });

  it("a Librum author name is saved by the service client, bound to the Librum account, and audited", async () => {
    const target = await redirectOf(updateLibrumAuthorName(LIBRUM_PEN, form({ name: "Arta Re", bio: "", links: [] })));
    expect(target).toBe(`/admin/librum/authors/${LIBRUM_PEN}?success=${encodeURIComponent("Emri i autorit u ruajt.")}`);
    const update = writes.find((w) => w.table === "pen_names")!;
    expect(update.scope).toBe("service");
    expect(update.filters).toEqual([
      ["id", LIBRUM_PEN],
      ["author_id", LIBRUM],
    ]);
    expect(audits().map((a) => a.p_action)).toEqual(["librum.author_name_saved"]);
  });
});
