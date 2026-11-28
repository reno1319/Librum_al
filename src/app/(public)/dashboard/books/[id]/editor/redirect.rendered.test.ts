import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// FV1: book_file_versions reads replaced by a settable double (default:
// no file was ever replaced); see src/lib/book-file-versions-test-double.ts.
vi.mock("@/lib/book-file-versions", async (importOriginal) => {
  const { bookFileVersionsDouble } = await import("@/lib/book-file-versions-test-double");
  return bookFileVersionsDouble(await importOriginal<object>());
});
const { bookFileVersionsDoubleState, resetBookFileVersionsDouble } = await import("@/lib/book-file-versions-test-double");

// BD15 P5a (P4 audit, render test for the editor redirect), P5b-3a: the
// old edit page is retired, so the editor takes every book of the
// author's -- a plain draft, a live book, a book in review (read-only),
// a taken-down book (edited like a draft, never sent) -- and every tab
// ends with the Veprime box. Only an unreadable state leaves it.

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  // Upload notes 1: the Details tab re-reads the pen names on return.
  useRouter: () => ({ refresh: () => undefined }),
}));
vi.mock("../../../editor-actions", () => ({
  saveBookDetails: { bind: () => async () => undefined },
  discardBookPendingChanges: { bind: () => async () => undefined },
}));
// BD15 P5b-2: a live book's waiting changes.
let pendingRead: { ok: true; pending: Record<string, unknown> | null; createdAt: string | null } | { ok: false } = {
  ok: true,
  pending: null,
  createdAt: null,
};
vi.mock("@/lib/catalog-write-client", () => ({ createCatalogWriteClient: () => ({}) }));
// BUILD 3: the author's Payment & tax readiness, as a yes/no double.
vi.mock("@/lib/author-tax-readiness", () => ({
  BUNDLE_PAYMENT_DETAILS_MISSING_MESSAGE: "bundle payment details missing",
  readPaymentDetailsReadiness: vi.fn(async () => "ready"),
  readAuthorPaymentDetailsReadinessAsStaff: vi.fn(async () => "ready"),
  readOwnPaymentDetailsState: vi.fn(async () => ({ ok: true, hasTaxDetails: true, hasBankAccount: true })),
}));
vi.mock("@/lib/book-pending-changes", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPendingChanges: async () => pendingRead,
}));
vi.mock("../../../actions", () => ({
  saveBookContent: { bind: () => async () => undefined },
  saveBookPricing: { bind: () => async () => undefined },
  cancelBookReview: { bind: () => async () => undefined },
  deleteBook: { bind: () => async () => undefined },
  unpublishBook: { bind: () => async () => undefined },
}));

type SentBack = { sentBackAt: string; reason: string; message: string };
type ReviewState =
  | { kind: "ok"; pending: boolean; approvalValid: boolean; latestSentBack: SentBack | null }
  | { kind: "unavailable" };
let reviewState: ReviewState;
vi.mock("@/lib/book-reviews", () => ({ getBookReviewState: async () => reviewState }));
type Takedown = { kind: "none" } | { kind: "active" } | { kind: "unavailable" };
let takedown: Takedown;
const NOTICE = { takenDownAt: "2026-10-19T10:00:00Z", reason: "copyright", message: "Proof please", bundleTitles: [] };
vi.mock("@/lib/book-takedowns", () => ({
  loadAuthorTakedownNoticeForBook: async () => ({ state: takedown, notice: takedown.kind === "active" ? NOTICE : null }),
}));
let maintenance = false;
vi.mock("@/lib/maintenance-mode", () => ({ resolveMaintenanceMode: () => maintenance }));
// P5b-3b (audit P5b-2 r2, R2-1 N8/N9): settable.
let rightsState: { kind: string };
vi.mock("@/lib/book-rights", () => ({ getRightsDeclarationState: async () => rightsState }));
vi.mock("@/lib/book-ai-disclosure", () => ({ readAiDisclosure: async () => ({ ok: true, answer: null }) }));

const USER_ID = "a1b2c3d4-1111-4111-8111-abcdef111111";
const BOOK_ID = "c3d4e5f6-2222-4222-8222-abcdef222222";
let book: Record<string, unknown>;
let penNameRows: { id: string; name: string; is_default: boolean }[] = [];

function chain(table: string) {
  const resolve = () =>
    Promise.resolve({ data: table === "books" ? book : table === "pen_names" ? penNameRows : [], error: null });
  const proxy: object = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "then") return (f: (v: unknown) => unknown, r?: (e: unknown) => unknown) => resolve().then(f, r);
        return () => proxy;
      },
    },
  );
  return proxy;
}
// P7a: the Pricing tab's sale box reads book_sale_state.
let saleRpc: { data: unknown; error: { code: string } | null } = { data: [], error: null };
const saleRpcCalls: string[] = [];
vi.mock("./sale-actions", () => ({ saveBookSale: { bind: () => async () => undefined }, endBookSale: { bind: () => async () => undefined } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER_ID } } }) },
    from: (table: string) => chain(table),
    rpc: async (name: string) => (saleRpcCalls.push(name), saleRpc),
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }) },
  }),
}));

const { default: BookEditorPage } = await import("./page");

async function render(tab = "details", extra: { mungon?: string; oferta?: string } = {}): Promise<string> {
  const element = await BookEditorPage({
    params: Promise.resolve({ id: BOOK_ID }),
    searchParams: Promise.resolve({ tab, ...extra }),
  });
  return renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);
}

const TO_DASHBOARD_ERROR = "REDIRECT:/dashboard?error=";
// A rights radio rendered as chosen, whichever attribute order.
const CHECKED_RIGHTS_RADIO = /<input(?=[^>]*name="rightsBasis")(?=[^>]*type="radio")[^>]*checked=""[^>]*>/;
const SENT_BACK: SentBack = { sentBackAt: "2026-11-04T12:00:00Z", reason: "broken_file", message: "Fix the file" };

beforeEach(() => {
  book = {
    id: BOOK_ID,
    author_id: USER_ID,
    title: "Libri im",
    subtitle: null,
    language: "sq",
    series_id: null,
    series_position: null,
    edition_number: null,
    pen_name_id: "p1",
    description: "",
    is_adult: false,
    reading_age_min: null,
    categories: null,
    keywords: "",
    original_author: null,
    status: "draft",
    published_at: null,
    file_path: null,
    cover_path: null,
    price_all: null,
    isbn: null,
    publisher: null,
  };
  reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: null };
  takedown = { kind: "none" };
  rightsState = { kind: "none" };
  pendingRead = { ok: true, pending: null, createdAt: null };
  maintenance = false;
  penNameRows = [];
  resetBookFileVersionsDouble();
});

describe("editor page: which books it takes", () => {
  // FV1 (fv2 a): the earlier files are read for the Content tab only.
  it("FV1: the Content tab lists the book's earlier files; other tabs don't read them", async () => {
    book.status = "published";
    book.description = "Live description";
    bookFileVersionsDoubleState.earlier = [
      { id: "77777777-7777-4777-8777-777777777771", liveFrom: "2026-10-05T10:00:00Z", replacedAt: "2026-11-02T10:00:00Z", sizeBytes: 1258291 },
    ];
    const html = await render("content");
    expect(html).toContain(">Skedarët e mëparshëm<");
    expect(html).toContain("skedar EPUB · në shitje 5 tetor 2026 – 2 nëntor 2026 · 1,2 MB");
    expect(bookFileVersionsDoubleState.calls).toEqual([{ fn: "readEarlierBookFiles", bookIds: [BOOK_ID] }]);
    bookFileVersionsDoubleState.calls = [];
    expect(await render("details")).not.toContain("Skedarët e mëparshëm");
    expect(bookFileVersionsDoubleState.calls).toEqual([]);
  });

  it("a plain draft renders the editor", async () => {
    const html = await render();
    expect(html).toContain("Libri im");
    expect(html).not.toContain("REDIRECT");
  });

  // BD15 P5b-2: a live book stays live and opens here.
  it("a live book renders the editor, marked as on sale, with the live notice", async () => {
    book.status = "published";
    book.description = "Live description";
    const html = await render();
    expect(html).toContain("Në shitje");
    expect(html).toContain("Hiqeni nga shitja ose fshijeni librin");
    expect(html).not.toContain("Hidhni ndryshimet");
  });

  it("a live book with waiting changes lists what changed and offers to discard them", async () => {
    book.status = "published";
    book.description = "Live description";
    pendingRead = {
      ok: true,
      pending: { filePath: null, coverPath: null, description: "New description", isAdult: false, originalAuthor: null },
      createdAt: "2026-11-04T10:00:00Z",
    };
    const html = await render();
    expect(html).toContain("Hidhni ndryshimet");
    expect(html).toContain("New description");
  });

  // Audit r1 F1: no rights record (the mock answers "none") -> own rights,
  // the only basis the database allows such a book, shown and sent.
  it("a live book with no rights record shows and sends own rights, not a missing step", async () => {
    book.status = "published";
    book.description = "Live description";
    const html = await render();
    expect(html).toContain('<input type="hidden" name="rightsBasis" value="own_rights"/>');
  });

  it("a draft with no rights record still asks for it", async () => {
    const html = await render();
    expect(html).not.toContain('<input type="hidden" name="rightsBasis"');
    // Audit P5b-2 r2, R2-1 N8: nothing pre-chosen, and still missing.
    expect(html).not.toMatch(CHECKED_RIGHTS_RADIO);
    expect(html).toMatch(/Të drejtat|rights/i);
  });

  // Upload notes 2 (Enkelejd 11-06): from the Pricing tab's to-do list
  // (?mungon=1), the Details tab marks the still-missing rights choice.
  it("upload notes 2: ?mungon=1 marks what is missing for the send; without it nothing", async () => {
    const flagged = await render("details", { mungon: "1" });
    expect(flagged).toContain('id="details-rightsBasis-error"');
    expect(flagged).toContain("Plotësojeni këtë para se ta dërgoni.");
    const plain = await render("details");
    expect(plain).not.toContain("Plotësojeni këtë para se ta dërgoni.");
    expect(await render("details", { mungon: "yes" })).not.toContain("Plotësojeni këtë para se ta dërgoni.");
  });

  it("audit P5b-2 r2, R2-1 N9: a live book whose rights can't be read gets no own-rights default", async () => {
    book.status = "published";
    book.description = "Live description";
    rightsState = { kind: "unavailable" };
    const html = await render();
    expect(html).not.toContain('<input type="hidden" name="rightsBasis" value="own_rights"/>');
    expect(html).not.toMatch(CHECKED_RIGHTS_RADIO);
  });

  it("a live book whose waiting changes cannot be read goes to the dashboard, nothing shown", async () => {
    book.status = "published";
    pendingRead = { ok: false };
    await expect(render()).rejects.toThrow("REDIRECT:/dashboard?error=");
  });

  // BD15 P5b-3a: in review, read-only here -- what was sent, no forms
  // but "Anuloni shqyrtimin" and the Veprime box.
  it("a draft waiting for review: read-only, what was sent, Anuloni shqyrtimin, no tabs or forms", async () => {
    reviewState = { kind: "ok", pending: true, approvalValid: false, latestSentBack: null };
    book.description = "Sent description";
    book.price_all = 0;
    const html = await render();
    expect(html).toContain("Në shqyrtim");
    expect(html).toContain("Çfarë dërguat");
    expect(html).toContain("Sent description");
    expect(html).toContain("Falas");
    expect(html).toContain("Anuloni shqyrtimin");
    expect(html).toContain("Librum po e kontrollon librin tuaj.");
    expect(html).not.toContain('aria-label="Pjesët e librit"');
    expect(html).not.toContain('name="title"');
    expect(html).not.toContain("Hiqeni nga shitja");
    expect(html).toContain('id="veprime"');
    expect(html).toContain(">Fshini<");
  });

  it("a live book in review: the sent (waiting) version, still on sale, take off sale offered", async () => {
    book.status = "published";
    book.description = "Live description";
    book.cover_path = "11111111-1111-4111-8111-111111111111/cover.jpg";
    reviewState = { kind: "ok", pending: true, approvalValid: false, latestSentBack: null };
    pendingRead = {
      ok: true,
      pending: {
        filePath: null,
        coverPath: "22222222-2222-4222-8222-222222222222/cover.jpg",
        description: "Waiting description",
        isAdult: false,
        originalAuthor: null,
      },
      createdAt: "2026-11-04T10:00:00Z",
    };
    const html = await render();
    expect(html).toContain("Waiting description");
    expect(html).not.toContain("Live description");
    expect(html).toContain("https://cdn/22222222-2222-4222-8222-222222222222/cover.jpg");
    expect(html).toContain("Libri mbetet në shitje siç është.");
    expect(html).toContain("Hiqeni nga shitja");
    expect(html).toContain("Ndryshimet që presin shqyrtim bëhen pjesë e draftit.");
  });

  it("a live book in review whose waiting changes can't be read: still read-only, with the live values", async () => {
    book.status = "published";
    book.description = "Live description";
    reviewState = { kind: "ok", pending: true, approvalValid: false, latestSentBack: null };
    pendingRead = { ok: false };
    const html = await render();
    expect(html).toContain("Çfarë dërguat");
    expect(html).toContain("Live description");
  });

  it("an unreadable review state goes to the dashboard, nothing shown", async () => {
    reviewState = { kind: "unavailable" };
    await expect(render()).rejects.toThrow(TO_DASHBOARD_ERROR);
  });

  it("an unreadable takedown state goes to the dashboard, nothing shown", async () => {
    takedown = { kind: "unavailable" };
    await expect(render()).rejects.toThrow(TO_DASHBOARD_ERROR);
  });

  // Renato 11-04, Q2 a: a taken-down book is edited like a draft.
  it("a taken-down book: Librum's notice, the editor's tabs, no delete", async () => {
    takedown = { kind: "active" };
    const html = await render();
    expect(html).toContain("Hequr nga Libraria");
    expect(html).toContain("Proof please");
    expect(html).toContain('aria-label="Pjesët e librit"');
    expect(html).toContain('name="title"');
    expect(html).not.toContain(">Fshini<");
    expect(html).toContain("nuk mund të fshihet");
  });

  // Audit P5b-3a r1, F1: Librum's "send it again" note never sits beside
  // a takedown (a send is refused, LB460).
  it("a taken-down book with a send-back on record shows no sent-back note", async () => {
    takedown = { kind: "active" };
    reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: SENT_BACK };
    const html = await render();
    expect(html).toContain("Hequr nga Libraria");
    expect(html).not.toContain("jua ktheu");
    expect(html).not.toContain("Fix the file");
  });

  it("a taken-down book in review: the takedown wins (editable, not read-only)", async () => {
    takedown = { kind: "active" };
    reviewState = { kind: "ok", pending: true, approvalValid: false, latestSentBack: null };
    const html = await render();
    expect(html).not.toContain("Çfarë dërguat");
    expect(html).toContain("Hequr nga Libraria");
  });

  // BD15 follow-up (walkthrough F3): "Si do ta shohin lexuesit" names the
  // author readers see -- the original author of a public-domain book,
  // never the uploader's pen name; a book of the author's own shows the pen name.
  function readerPreview(html: string): string {
    const start = html.indexOf(">Si do ta shohin lexuesit<");
    expect(start).toBeGreaterThan(-1);
    return html.slice(start, html.indexOf("</section>", start));
  }

  it("the Pricing preview of a public-domain book shows the original author, not the pen name", async () => {
    penNameRows = [{ id: "p1", name: "Review Author", is_default: true }];
    book = { ...book, original_author: "Autor Prove" };
    const preview = readerPreview(await render("pricing"));
    expect(preview).toContain("Autor Prove");
    expect(preview).not.toContain("Review Author");
  });

  it("the Pricing preview of a live public-domain book follows its waiting original author", async () => {
    penNameRows = [{ id: "p1", name: "Review Author", is_default: true }];
    book = { ...book, status: "published", published_at: "2026-11-01T10:00:00Z", original_author: "Autor Prove" };
    pendingRead = {
      ok: true,
      pending: { filePath: null, coverPath: null, description: "", isAdult: false, originalAuthor: "Autor i Ri" },
      createdAt: "2026-11-05T10:00:00Z",
    };
    const preview = readerPreview(await render("pricing"));
    expect(preview).toContain("Autor i Ri");
    expect(preview).not.toContain("Review Author");
  });

  it("the Pricing preview of the author's own book shows the pen name", async () => {
    penNameRows = [{ id: "p1", name: "Review Author", is_default: true }];
    const preview = readerPreview(await render("pricing"));
    expect(preview).toContain("Review Author");
  });

  // BD15 follow-up (P7 audit N5): the editor greys a picked edition's frozen fields.
  it("a picked public-domain edition's Details tab greys the frozen fields; another live book's doesn't", async () => {
    const liveBook = { ...book, status: "published", published_at: "2026-11-01T10:00:00Z", description: "Hyrje" };
    book = { ...liveBook, pd_work_id: "w1" };
    expect(await render()).toMatch(/<input(?=[^>]*name="subtitle")(?=[^>]*disabled="")[^>]*>/);
    book = { ...liveBook, pd_work_id: null };
    expect(await render()).not.toMatch(/<input(?=[^>]*name="subtitle")(?=[^>]*disabled="")[^>]*>/);
  });

  it("a taken-down book's Pricing tab: Send blocked with the reason", async () => {
    takedown = { kind: "active" };
    const html = await render("pricing");
    expect(html).toContain("Librum e hoqi këtë libër, prandaj nuk mund ta dërgoni tani.");
  });

  it("the Veprime box: a draft gets Preview and Delete, a live book gets Hiqeni nga shitja and no Delete", async () => {
    let html = await render();
    expect(html).toContain('id="veprime"');
    expect(html).toContain(`href="/libra/${BOOK_ID}"`);
    expect(html).toContain(">Fshini<");
    expect(html).not.toContain("Hiqeni nga shitja");
    book.status = "published";
    book.description = "Live description";
    html = await render("content");
    expect(html).toContain("Hiqeni nga shitja");
    // P6 Q4 a (Renato 11-05): no Delete on a live book, a note instead.
    expect(html).not.toContain(">Fshini<");
    expect(html).toContain("Për ta fshirë, hiqeni fillimisht nga shitja.");
    expect(html).not.toContain(`href="/libra/${BOOK_ID}"`);
    // The live notice's link goes down to the box, not to another page.
    expect(html).toContain('href="#veprime"');
  });

  // P5b-3a: a live book's sent-back note belongs to the changes it was
  // sent with -- gone once they're discarded or replaced by newer ones.
  it("a live book's sent-back note: shown with the changes it was about, named as changes", async () => {
    book.status = "published";
    book.description = "Live description";
    reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: SENT_BACK };
    pendingRead = {
      ok: true,
      pending: { filePath: null, coverPath: null, description: "Changed", isAdult: false, originalAuthor: null },
      createdAt: "2026-11-04T09:00:00Z",
    };
    const html = await render();
    expect(html).toContain("Librum jua ktheu ndryshimet");
    expect(html).toContain("Fix the file.");
  });

  it("a live book's sent-back note is gone after the changes are discarded", async () => {
    book.status = "published";
    book.description = "Live description";
    reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: SENT_BACK };
    const html = await render();
    expect(html).not.toContain("Librum jua ktheu");
  });

  it("a live book's sent-back note is gone when the waiting changes were first saved after it", async () => {
    book.status = "published";
    book.description = "Live description";
    reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: SENT_BACK };
    pendingRead = {
      ok: true,
      pending: { filePath: null, coverPath: null, description: "Newer", isAdult: false, originalAuthor: null },
      createdAt: "2026-11-04T13:00:00Z",
    };
    const html = await render();
    expect(html).not.toContain("Librum jua ktheu");
  });

  it("a draft's sent-back note stays until it is sent again, naming the book", async () => {
    reviewState = { kind: "ok", pending: false, approvalValid: false, latestSentBack: SENT_BACK };
    const html = await render();
    expect(html).toContain("Librum jua ktheu këtë libër për ndryshime");
  });

  // ALL-CUTOVER APP-A, carried over from the old edit page.
  it("maintenance mode: the notice, before any Supabase call", async () => {
    maintenance = true;
    const html = await render();
    expect(html).not.toContain("Libri im");
    expect(html).not.toContain("REDIRECT");
  });

  // P7a (bp12 b, sp2 a, sp9 a): the sale box under the price, on a live paid book only.
  it("the Pricing tab of a live paid book shows the sale box; a set sale locks the normal price", async () => {
    book = { ...book, status: "published", published_at: "2026-09-01T10:00:00Z", price_all: 399, description: "Hyrje" };
    saleRpcCalls.length = 0;
    saleRpc = { data: [{ normal_price_all: 399, earliest_first_day: "2026-11-28", sale_price_all: null, first_day: null, last_day: null, set_by: null, status: null }], error: null };
    let html = await render("pricing");
    expect(html).toContain('id="pricing-sale"');
    expect(html).toContain("Ruaj ofertën");
    expect(html).not.toContain("Çmimi i zakonshëm nuk ndryshon sa kohë ka ofertë");
    expect(saleRpcCalls).toEqual(["book_sale_state"]);
    saleRpc = {
      data: [{ normal_price_all: 399, earliest_first_day: "2026-11-28", sale_price_all: 299, first_day: "2026-11-28", last_day: "2026-12-05", set_by: "author", status: "on" }],
      error: null,
    };
    html = await render("pricing", { oferta: "ok" });
    expect(html).toContain("Oferta po zbatohet: 299 lekë (−25%)");
    expect(html).toContain("Oferta u ruajt.");
    expect(html).toContain("Çmimi i zakonshëm nuk ndryshon sa kohë ka ofertë (deri më 5 dhjetor).");
  });

  it("no sale box on a draft, a free book, another tab, or when the read fails", async () => {
    saleRpcCalls.length = 0;
    book = { ...book, status: "draft", price_all: 399 };
    expect(await render("pricing")).not.toContain('id="pricing-sale"');
    book = { ...book, status: "published", published_at: "2026-09-01T10:00:00Z", price_all: 0, description: "Hyrje" };
    expect(await render("pricing")).not.toContain('id="pricing-sale"');
    book = { ...book, price_all: 399 };
    expect(await render("details")).not.toContain('id="pricing-sale"');
    expect(saleRpcCalls).toEqual([]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    saleRpc = { data: null, error: { code: "42501" } };
    expect(await render("pricing")).not.toContain('id="pricing-sale"');
    saleRpc = { data: [], error: null };
  });

  it("another author's book is not found", async () => {
    book.author_id = "b0000000-0000-4000-8000-000000000000";
    await expect(render()).rejects.toThrow("NOT_FOUND");
  });
});
