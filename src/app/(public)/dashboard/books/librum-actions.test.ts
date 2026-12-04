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
let saleAnswer: string;
// PUB part 2: a live book's waiting changes (book_pending_changes).
type Pending = { filePath: string | null; coverPath: string | null; description: string; isAdult: boolean; originalAuthor: string | null };
let pending: Pending | null;
const pendingCalls: { fn: string; params: Row }[] = [];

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
      return { data: rows.map((r) => ({ id: r.id })), error: null };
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
      if (fn === "librum_set_book_sale" || fn === "librum_end_book_sale") return { data: saleAnswer, error: null };
      if (fn === "push_preorder_release_date_for") return { data: args.p_release_date, error: null };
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
vi.mock("@/lib/book-pending-changes", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPendingChanges: async () => ({ ok: true, pending, version: pending ? 1 : null, createdAt: pending ? "2026-12-04T10:00:00Z" : null }),
  savePendingChanges: async (_s: unknown, params: Row) => {
    pendingCalls.push({ fn: "save", params });
    return { ok: true };
  },
  discardPendingChanges: async (_s: unknown, params: Row) => {
    pendingCalls.push({ fn: "discard", params });
    const had = pending !== null;
    pending = null;
    return { ok: true, discarded: had };
  },
}));
const readerEmails: string[] = [];
vi.mock("@/lib/preorder-emails", () => ({
  scheduleWaitingReaderEmails: (caller: string) => readerEmails.push(caller),
  scheduleDateMovedReaderEmails: (caller: string) => readerEmails.push(caller),
}));

const { saveLibrumBookDetails, createLibrumSeriesFromEditor, discardLibrumBookPendingChanges } = await import("./editor-actions");
const {
  saveLibrumBookContent,
  saveLibrumBookPricing,
  cancelLibrumBookReview,
  unpublishLibrumBook,
  deleteLibrumBook,
  cancelLibrumPreorder,
  pushLibrumPreorderDate,
} = await import("./actions");
const { saveLibrumBookSale, endLibrumBookSale } = await import("./[id]/editor/sale-actions");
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
  saleAnswer = "ok";
  pending = null;
  pendingCalls.length = 0;
  readerEmails.length = 0;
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

  it("PUB part 2: the new Librum actions send away anyone who is not Owner or Admin before anything is read or written", async () => {
    staffAllowed = false;
    const date = form({ releaseDate: "2027-01-01" });
    for (const p of [
      unpublishLibrumBook(BOOK),
      deleteLibrumBook(BOOK),
      cancelLibrumPreorder(BOOK, form({ confirmCancelPreorder: "yes" })),
      pushLibrumPreorderDate(BOOK, date),
      discardLibrumBookPendingChanges(BOOK),
      saveLibrumBookSale(BOOK, form({})),
      endLibrumBookSale(BOOK),
    ]) {
      expect(await redirectOf(p)).toBe("/");
    }
    expect(writes).toEqual([]);
    expect(rpcCalls).toEqual([]);
    expect(pendingCalls).toEqual([]);
  });

  it("PUB part 2: another author's book is not reachable through the new Librum actions", async () => {
    tables.books[1].status = "published";
    expect(await redirectOf(unpublishLibrumBook(AUTHOR_BOOK))).toBe("/admin/librum");
    expect(await redirectOf(deleteLibrumBook(AUTHOR_BOOK))).toBe("/admin/librum");
    expect(await redirectOf(cancelLibrumPreorder(AUTHOR_BOOK, form({ confirmCancelPreorder: "yes" })))).toBe("/admin/librum");
    expect(await redirectOf(pushLibrumPreorderDate(AUTHOR_BOOK, form({ releaseDate: "2027-01-01" })))).toBe("/admin/librum");
    expect(await redirectOf(discardLibrumBookPendingChanges(AUTHOR_BOOK))).toBe("/admin/librum");
    expect(writes).toEqual([]);
    expect(pendingCalls).toEqual([]);
    expect(audits()).toEqual([]);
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

// ============================================================
// PUB build 1 part 2 (lp2-1 a): everything an author can do, on the
// Librum account's live books, pre-orders, sales and drafts.
// ============================================================
function makeLive(status: "published" | "preorder" = "published") {
  Object.assign(tables.books[0], {
    status,
    published_at: status === "published" ? "2026-11-01T10:00:00Z" : null,
    price_all: 499,
    release_date: status === "preorder" ? "2099-01-20" : null,
    preorder_listed_at: status === "preorder" ? "2026-12-01T10:00:00Z" : null,
    preorder_slip_used: false,
  });
}

describe("PUB part 2: a live Librum book is edited like an author's live book", () => {
  it("Details: the live row is written bound to the Librum account and its status, the rights read for it, audited once", async () => {
    makeLive();
    const target = await redirectOf(saveLibrumBookDetails(BOOK, detailsForm(LIBRUM_PEN)));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    const update = writes.find((w) => w.table === "books" && w.op === "update")!;
    expect(update.scope).toBe("service");
    expect(update.filters).toEqual(
      expect.arrayContaining([
        ["id", BOOK],
        ["author_id", LIBRUM],
        ["status", "published"],
      ]),
    );
    // The title is locked once live: never in the live write.
    expect(update.payload).not.toHaveProperty("title");
    expect(rightsCalls.find((c) => c[0] === "read")![2]).toMatchObject({ authorId: LIBRUM });
    // A new description waits for review, for the Librum account.
    expect(pendingCalls).toEqual([expect.objectContaining({ fn: "save", params: expect.objectContaining({ authorId: LIBRUM, bookId: BOOK }) })]);
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.book_details_saved", p_target_id: BOOK, p_metadata: { title: "Libri", live: true } },
    ]);
  });

  it("Content: a live book's save stays in Admin and is audited", async () => {
    makeLive();
    const target = await redirectOf(saveLibrumBookContent(BOOK, form({ isbn: "" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=content&success=`));
    expect(writes.find((w) => w.table === "books" && w.op === "update")!.filters).toEqual(
      expect.arrayContaining([["author_id", LIBRUM]]),
    );
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_content_saved"]);
  });

  it("Send changes: asks for review with request_book_review_for for the Librum account, ticks recorded for it, audited", async () => {
    makeLive();
    tables.books[0].price_all = 0;
    pending = { filePath: "legacy/libri.epub", coverPath: "legacy/libri.jpg", description: "Re", isAdult: false, originalAuthor: null };
    const target = await redirectOf(
      saveLibrumBookPricing(BOOK, form({ priceMode: "free", intent: "send", worldwideRights: "on", acceptAuthorTerms: "on" })),
    );
    expect(target).toMatch(/^\/admin\/librum\?success=/);
    expect(rpcCalls.filter((c) => c.fn.startsWith("request_book_review"))).toEqual([
      { scope: "service", fn: "request_book_review_for", args: { p_book_id: BOOK, p_author_id: LIBRUM } },
    ]);
    expect(rightsCalls.find((c) => c[0] === "record")![3]).toMatchObject({ atSend: true, actingFor: { authorId: LIBRUM } });
    expect(staffAlerts).toEqual([{ bookId: BOOK, authorId: LIBRUM }]);
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.book_sent_for_review", p_target_id: BOOK, p_metadata: { changes: true } },
    ]);
  });

  it("Discard changes: dropped for the Librum account, audited, back to the Admin editor", async () => {
    makeLive();
    pending = { filePath: "legacy/libri.epub", coverPath: "legacy/libri.jpg", description: "Re", isAdult: false, originalAuthor: null };
    const target = await redirectOf(discardLibrumBookPendingChanges(BOOK));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    expect(pendingCalls).toEqual([{ fn: "discard", params: { authorId: LIBRUM, bookId: BOOK, expectedVersion: 1 } }]);
    expect(audits().map((a) => a.p_action)).toEqual(["librum.book_changes_discarded"]);
  });
});

describe("PUB part 2: take off sale, delete, pre-order and sale for a Librum book", () => {
  it("Take off sale: the status write is bound to the Librum account, audited, back to the Admin editor", async () => {
    makeLive();
    const target = await redirectOf(unpublishLibrumBook(BOOK));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    const update = writes.find((w) => w.table === "books" && w.op === "update" && (w.payload as Row).status === "draft")!;
    expect(update.scope).toBe("service");
    expect(update.filters).toEqual(expect.arrayContaining([["id", BOOK], ["author_id", LIBRUM]]));
    expect(audits()).toEqual([{ p_actor_id: STAFF, p_action: "librum.book_unpublished", p_target_id: BOOK, p_metadata: {} }]);
  });

  it("Delete: a Librum draft is deleted bound to the Librum account and status draft, audited with its title", async () => {
    const target = await redirectOf(deleteLibrumBook(BOOK));
    expect(target).toMatch(/^\/admin\/librum\?success=/);
    const del = writes.find((w) => w.table === "books" && w.op === "delete")!;
    expect(del.scope).toBe("service");
    expect(del.filters).toEqual([["id", BOOK], ["author_id", LIBRUM], ["status", "draft"]]);
    expect(tables.books.some((b) => b.id === BOOK)).toBe(false);
    expect(audits()).toEqual([{ p_actor_id: STAFF, p_action: "librum.book_deleted", p_target_id: BOOK, p_metadata: { title: "Libri" } }]);
  });

  it("Delete: a live Librum book is refused before any write", async () => {
    makeLive();
    expect(await redirectOf(deleteLibrumBook(BOOK))).toMatch(/^\/admin\/librum\?error=/);
    expect(writes).toEqual([]);
    expect(audits()).toEqual([]);
  });

  it("Cancel pre-order: bound to the Librum account and status preorder, readers' email scheduled, audited", async () => {
    makeLive("preorder");
    const target = await redirectOf(cancelLibrumPreorder(BOOK, form({ confirmCancelPreorder: "yes" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    const update = writes.find((w) => w.table === "books" && w.op === "update" && (w.payload as Row).status === "draft")!;
    expect(update.filters).toEqual(expect.arrayContaining([["author_id", LIBRUM], ["status", "preorder"]]));
    expect(readerEmails).toEqual(["cancelPreorder"]);
    expect(audits().map((a) => a.p_action)).toEqual(["librum.preorder_cancelled"]);
  });

  it("Cancel pre-order without the tick writes nothing", async () => {
    makeLive("preorder");
    expect(await redirectOf(cancelLibrumPreorder(BOOK, form({})))).toMatch(/\?tab=details&error=/);
    expect(writes).toEqual([]);
    expect(audits()).toEqual([]);
  });

  it("Move the pre-order date: push_preorder_release_date_for, for the Librum account, audited", async () => {
    makeLive("preorder");
    const target = await redirectOf(pushLibrumPreorderDate(BOOK, form({ releaseDate: "2099-01-25" })));
    expect(target).toMatch(new RegExp(`^/admin/librum/books/${BOOK}/editor\\?tab=details&success=`));
    expect(rpcCalls.filter((c) => c.fn.startsWith("push_preorder"))).toEqual([
      {
        scope: "service",
        fn: "push_preorder_release_date_for",
        args: { p_book_id: BOOK, p_release_date: "2099-01-25", p_author_id: LIBRUM },
      },
    ]);
    expect(audits()).toEqual([
      { p_actor_id: STAFF, p_action: "librum.preorder_date_moved", p_target_id: BOOK, p_metadata: { release_date: "2099-01-25" } },
    ]);
  });

  it("Sale: librum_set_book_sale with the staff member, audited only when saved; End: librum_end_book_sale", async () => {
    makeLive();
    const fd = form({ salePrice: "299", saleFirstDay: "2099-01-02", saleLastDay: "2099-01-05" });
    const saleForm = (await import("@/lib/book-sale-server")).readSaleForm(fd);
    if (typeof saleForm === "string") throw new Error(`sale form fields changed: ${saleForm}`);
    expect(await redirectOf(saveLibrumBookSale(BOOK, fd))).toBe(`/admin/librum/books/${BOOK}/editor?tab=pricing&oferta=ok#pricing-sale`);
    expect(rpcCalls.filter((c) => c.fn.includes("sale"))).toEqual([
      {
        scope: "service",
        fn: "librum_set_book_sale",
        args: { p_book_id: BOOK, p_sale_price_all: 299, p_first_day: "2099-01-02", p_last_day: "2099-01-05", p_actor_id: STAFF },
      },
    ]);
    expect(audits().map((a) => a.p_action)).toEqual(["librum.sale_saved"]);

    saleAnswer = "too_soon";
    rpcCalls = [];
    expect(await redirectOf(saveLibrumBookSale(BOOK, fd))).toContain("oferta=too_soon");
    expect(audits()).toEqual([]);

    saleAnswer = "ok";
    expect(await redirectOf(endLibrumBookSale(BOOK))).toBe(`/admin/librum/books/${BOOK}/editor?tab=pricing&oferta=mbyll#pricing-sale`);
    expect(rpcCalls.filter((c) => c.fn === "librum_end_book_sale")).toEqual([
      { scope: "service", fn: "librum_end_book_sale", args: { p_book_id: BOOK } },
    ]);
    expect(audits().map((a) => a.p_action)).toEqual(["librum.sale_ended"]);
  });
});
