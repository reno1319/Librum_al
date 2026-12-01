import { describe, expect, it } from "vitest";
import {
  AI_ANSWER_LABELS,
  adminBookDetailRows,
  ALLOWED_AGAIN_SUCCESS_MESSAGE,
  BOOKS_FILTERS,
  CHOOSE_REASON_MESSAGE,
  GENERIC_TAKEDOWN_ERROR_MESSAGE,
  MESSAGE_TOO_LONG_MESSAGE,
  WRITE_MESSAGE_MESSAGE,
  bookStateLabel,
  bookListChip,
  CHECKLIST_INCOMPLETE_MESSAGE,
  GENERIC_REVIEW_ERROR_MESSAGE,
  approveReadinessMessage,
  mapReviewRpcError,
  validateApproveForm,
  validateSendBackForm,
  booksListHref,
  booksSearchPattern,
  buildBooksSearchOrFilter,
  describeBookEyebrow,
  isUuid,
  mapTakedownRpcError,
  parseBooksFilter,
  parseBooksPage,
  parseBooksSearch,
  quotePostgrestValue,
  resolveTakedownReport,
  validateUnpublishForm,
} from "./book-admin-logic";

// ADMIN-2-TAKEDOWN: the pure decisions behind /admin/books and
// /admin/books/[id].
const PEN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AUTHOR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REPORT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("books list filters (B)", () => {
  // ADMIN-3-REVIEW (G): "In review" joins the filters.
  it("offers All, Live, In review, Draft and Taken down", () => {
    expect(BOOKS_FILTERS.map((f) => f.label)).toEqual(["All", "Live", "Pre-orders", "In review", "Draft", "Taken down"]);
    expect(parseBooksFilter("in_review")).toBe("in_review");
  });

  it("reads a known filter and falls back to All", () => {
    expect(parseBooksFilter("live")).toBe("live");
    expect(parseBooksFilter("draft")).toBe("draft");
    expect(parseBooksFilter(["taken_down", "live"])).toBe("taken_down");
    expect(parseBooksFilter("published")).toBe("all");
    expect(parseBooksFilter(undefined)).toBe("all");
  });

  it("reads a page number, never below 1", () => {
    expect(parseBooksPage("3")).toBe(3);
    expect(parseBooksPage("0")).toBe(1);
    expect(parseBooksPage("-2")).toBe(1);
    expect(parseBooksPage("2abc")).toBe(1);
    expect(parseBooksPage(undefined)).toBe(1);
  });

  it("trims the search and caps it at 100 characters", () => {
    expect(parseBooksSearch("  Kënga  ")).toBe("Kënga");
    expect(parseBooksSearch("x".repeat(150))).toHaveLength(100);
    expect(parseBooksSearch(42)).toBe("");
  });

  it("builds list links that keep the filter and search", () => {
    expect(booksListHref("all", "")).toBe("/admin/books");
    expect(booksListHref("live", "a&b")).toBe("/admin/books?status=live&q=a%26b");
    expect(booksListHref("draft", "", 2)).toBe("/admin/books?status=draft&page=2");
  });

  it("labels a row Live, Draft or Taken down", () => {
    expect(bookStateLabel("published", false)).toBe("Live");
    expect(bookStateLabel("draft", false)).toBe("Draft");
    expect(bookStateLabel("draft", true)).toBe("Taken down");
  });

  it("IR1: a live, pre-order or taken-down book with waiting changes says so", () => {
    expect(bookListChip("published", false, true)).toEqual({ label: "Live · changes in review", tone: "In review" });
    expect(bookListChip("preorder", false, true)).toEqual({ label: "Pre-order · changes in review", tone: "In review" });
    expect(bookListChip("draft", true, true)).toEqual({ label: "Taken down · changes in review", tone: "Taken down" });
    expect(bookListChip("draft", false, true)).toEqual({ label: "In review", tone: "In review" });
    expect(bookListChip("published", false, false)).toEqual({ label: "Live", tone: "Live" });
    expect(bookListChip("preorder", false, false)).toEqual({ label: "Pre-order", tone: "Pre-order" });
    expect(bookListChip("draft", false, false)).toEqual({ label: "Draft", tone: "Draft" });
    expect(bookListChip("draft", true, false)).toEqual({ label: "Taken down", tone: "Taken down" });
  });
});

describe("books search escaping (S5)", () => {
  it("makes %, _ and backslash match themselves", () => {
    expect(booksSearchPattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });

  it("quotes a PostgREST value, escaping backslash and double quote", () => {
    expect(quotePostgrestValue('a"b\\c')).toBe('"a\\"b\\\\c"');
  });

  it("keeps filter syntax in the search as data", () => {
    const filter = buildBooksSearchOrFilter('x),author_id.eq.1,title.ilike."', [], []);
    // `_` is ILIKE-escaped (\_), then that backslash is quoted (\\_).
    expect(filter).toBe('title.ilike."%x),author\\\\_id.eq.1,title.ilike.\\"%"');
    expect(filter.split(",title.ilike.").length).toBe(2);
  });

  it("adds the matching pen names and authors, dropping anything that is not a uuid", () => {
    expect(buildBooksSearchOrFilter("ana", [PEN, "not-a-uuid"], [AUTHOR, "1),x"])).toBe(
      `title.ilike."%ana%",pen_name_id.in.(${PEN}),author_id.in.(${AUTHOR})`,
    );
  });
});

describe("the book page eyebrow (C)", () => {
  it("shows the live price, free, draft and taken down", () => {
    expect(describeBookEyebrow({ status: "published", price_all: 499 }, false)).toBe("Live · Paid · 499 lekë");
    expect(describeBookEyebrow({ status: "published", price_all: 0 }, false)).toBe("Live · Free");
    expect(describeBookEyebrow({ status: "draft", price_all: 499 }, false)).toBe("Draft");
    expect(describeBookEyebrow({ status: "draft", price_all: 0 }, true)).toBe("Taken down");
  });

  it("never invents a price it can't read", () => {
    expect(describeBookEyebrow({ status: "published", price_all: null }, false)).toBe("Live · Price unavailable");
  });
});

describe("?report= (D)", () => {
  const open = [{ id: REPORT }];

  it("counts only an open report of this book", () => {
    expect(resolveTakedownReport(REPORT, open)).toEqual({ id: REPORT });
    expect(resolveTakedownReport(REPORT.toUpperCase(), open)).toEqual({ id: REPORT });
    expect(resolveTakedownReport(PEN, open)).toBeNull();
    expect(resolveTakedownReport("not-a-uuid", open)).toBeNull();
    expect(resolveTakedownReport(undefined, open)).toBeNull();
  });
});

describe("validateUnpublishForm", () => {
  function form(fields: Record<string, string>): FormData {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  }

  it("accepts a reason and a message, trimmed, with an optional report", () => {
    expect(validateUnpublishForm(form({ reason: "copyright", message: "  Proof, please.  ", reportId: REPORT }))).toEqual(
      { ok: true, reason: "copyright", message: "Proof, please.", reportId: REPORT },
    );
    expect(validateUnpublishForm(form({ reason: "other", message: "Why", reportId: "x" }))).toEqual({
      ok: true,
      reason: "other",
      message: "Why",
      reportId: null,
    });
  });

  it("refuses an unknown reason, an empty message and an over-long one", () => {
    expect(validateUnpublishForm(form({ reason: "spam", message: "x" }))).toEqual({ ok: false, error: CHOOSE_REASON_MESSAGE });
    expect(validateUnpublishForm(form({ reason: "other", message: "   " }))).toEqual({ ok: false, error: WRITE_MESSAGE_MESSAGE });
    expect(validateUnpublishForm(form({ reason: "other", message: "x".repeat(2001) }))).toEqual({
      ok: false,
      error: MESSAGE_TOO_LONG_MESSAGE,
    });
    expect(validateUnpublishForm(form({ reason: "other", message: "x".repeat(2000) })).ok).toBe(true);
  });
});

describe("mapTakedownRpcError", () => {
  it("maps a deadlock to a retry", () => {
    expect(mapTakedownRpcError({ code: "40P01", message: "deadlock detected" })).toBe("Please try again.");
  });

  it("maps the RPC's own messages to plain words", () => {
    expect(mapTakedownRpcError({ message: "this book is already taken down" })).toBe("This book is already taken down.");
    expect(mapTakedownRpcError({ message: "not authorized" })).toBe("You don't have permission to unpublish books.");
    expect(mapTakedownRpcError({ message: "no open report for this book" })).toMatch(/no longer open/);
    expect(mapTakedownRpcError({ message: "this book is not taken down" })).toBe("This book is not taken down.");
  });

  it("never shows raw database text", () => {
    expect(mapTakedownRpcError({ code: "42501", message: "permission denied for table books" })).toBe(
      GENERIC_TAKEDOWN_ERROR_MESSAGE,
    );
    expect(mapTakedownRpcError(null)).toBe(GENERIC_TAKEDOWN_ERROR_MESSAGE);
  });
});

it("isUuid", () => {
  expect(isUuid(REPORT)).toBe(true);
  expect(isUuid("x")).toBe(false);
  expect(isUuid(null)).toBe(false);
  expect(ALLOWED_AGAIN_SUCCESS_MESSAGE).toBe("The author can publish this book again.");
});

// ADMIN-3-REVIEW (G, H)
describe("in review: labels, the approve and send-back forms, RPC errors", () => {
  const REVIEW = "44444444-4444-4444-8444-444444444444";
  const BOOK = "22222222-2222-4222-8222-222222222222";

  it("labels a draft with a pending review In review; a takedown still wins", () => {
    expect(bookStateLabel("draft", false, true)).toBe("In review");
    expect(bookStateLabel("draft", true, true)).toBe("Taken down");
    expect(bookStateLabel("published", false, true)).toBe("Live");
    expect(describeBookEyebrow({ status: "draft", price_all: 0 }, false, true)).toBe("In review");
    expect(describeBookEyebrow({ status: "draft", price_all: 0 }, true, true)).toBe("Taken down");
  });

  function approveForm(checks: string[], extra: Record<string, string> = {}): FormData {
    const fd = new FormData();
    fd.set("reviewId", REVIEW);
    fd.set("bookId", BOOK);
    fd.set("filePath", "a/b/c.epub");
    fd.set("coverPath", "");
    for (const key of checks) fd.set(key, "on");
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  }
  // BD15 P5b-3a (Renato 11-04, b): three boxes; "rights_ok" records both
  // stored rights checks.
  const ALL = ["cover_is_fine", "file_opens", "rights_ok"];

  it("approve needs all three checks and returns the canonical four-key checklist and the rendered paths", () => {
    const ok = validateApproveForm(approveForm(ALL));
    expect(ok).toEqual({
      ok: true,
      reviewId: REVIEW,
      bookId: BOOK,
      filePath: "a/b/c.epub",
      coverPath: null,
      checklist: { cover_is_fine: true, file_opens: true, not_someone_elses_work: true, rights_declared: true },
    });
    for (const missing of ALL) {
      expect(validateApproveForm(approveForm(ALL.filter((k) => k !== missing)))).toEqual({
        ok: false,
        error: CHECKLIST_INCOMPLETE_MESSAGE,
      });
    }
    expect(validateApproveForm(approveForm(ALL, { reviewId: "nope" })).ok).toBe(false);
    // The two old rights boxes alone no longer count.
    expect(
      validateApproveForm(approveForm(["cover_is_fine", "file_opens", "not_someone_elses_work", "rights_declared"])),
    ).toEqual({ ok: false, error: CHECKLIST_INCOMPLETE_MESSAGE });
  });

  it("send back takes a send-back reason (never Author asked) and a trimmed message of at most 2000", () => {
    const fd = (reason: string, message: string) => {
      const f = new FormData();
      f.set("reviewId", REVIEW);
      f.set("bookId", BOOK);
      f.set("reason", reason);
      f.set("message", message);
      return f;
    };
    expect(validateSendBackForm(fd("broken_file", "  Fix it.  "))).toEqual({
      ok: true,
      reviewId: REVIEW,
      bookId: BOOK,
      reason: "broken_file",
      message: "Fix it.",
    });
    expect(validateSendBackForm(fd("author_asked", "x"))).toEqual({ ok: false, error: "Choose a reason." });
    expect(validateSendBackForm(fd("other", "   "))).toEqual({ ok: false, error: "Write a message to the author." });
    expect(validateSendBackForm(fd("other", "x".repeat(2001))).ok).toBe(false);
    expect(validateSendBackForm(fd("other", "x".repeat(2000))).ok).toBe(true);
  });

  it("maps the RPC's refusals and never shows raw text", () => {
    expect(mapReviewRpcError({ message: "the author changed the file or cover" })).toBe(
      "The author changed the file or cover. Reload and check again.",
    );
    expect(mapReviewRpcError({ message: "the author changed the book" })).toBe(
      "The author changed the book. Reload and check again.",
    );
    expect(mapReviewRpcError({ message: "not authorized" })).toBe("You don't have permission to review books.");
    expect(mapReviewRpcError({ message: "relation x does not exist" })).toBe(GENERIC_REVIEW_ERROR_MESSAGE);
    // PEOPLE-1 audit N3: the suspended-author trigger, matched by code.
    expect(mapReviewRpcError({ code: "LB464", message: "This account is suspended. Its books can't be published..." })).toBe(
      "This author's account is suspended. Lift the suspension before approving.",
    );
    expect(mapReviewRpcError({ code: "40P01", message: "deadlock" })).toBe("Please try again.");
  });

  it("names every publish-gate refusal to staff", () => {
    for (const reason of ["missing_all_price", "missing_description", "missing_rights", "rights_unavailable", "paid_mode_required"] as const) {
      expect(approveReadinessMessage(reason).length).toBeGreaterThan(10);
    }
  });
});

describe("adminBookDetailRows (walkthrough F1+F2)", () => {
  const base = { is_adult: false };
  const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

  it("maps the AI answer: yes, no, never answered, unreadable", () => {
    const of = (aiUsed: boolean | null | undefined) =>
      adminBookDetailRows({ book: base, aiUsed, seriesTitle: null, contributors: [] })[0];
    expect(of(true)).toEqual({ label: "AI used", value: AI_ANSWER_LABELS.yes });
    expect(of(false)).toEqual({ label: "AI used", value: "No" });
    expect(of(null)).toEqual({ label: "AI used", value: "Not answered" });
    expect(of(undefined)).toEqual({ label: "AI used", value: "Couldn’t load the AI answer.", unreadable: true });
  });

  // Upload notes C.
  it("shows the book type after the AI answer, or Not set", () => {
    const of = (book_type: string | null) =>
      adminBookDetailRows({ book: { ...base, book_type }, aiUsed: null, seriesTitle: null, contributors: [] });
    expect(of("Roman")[1]).toEqual({ label: "Book type", value: "Roman" });
    expect(value(of(null), "Book type")).toBe("Not set");
  });

  it("falls back to genre, the legacy edition, and says Not set / None when empty", () => {
    const rows = adminBookDetailRows({
      book: { ...base, categories: [], genre: "Poezi", edition: " Botimi i dytë ", keywords: " , ", publisher: "  ", isbn: null },
      aiUsed: null,
      seriesTitle: null,
      contributors: [],
    });
    expect(value(rows, "Category")).toBe("Poezi");
    expect(value(rows, "Edition")).toBe("Botimi i dytë");
    expect(value(rows, "Keywords")).toBe("None");
    expect(value(rows, "Publisher")).toBe("Not set");
    expect(value(rows, "ISBN")).toBe("Not set");
    expect(value(rows, "Reading age")).toBe("Not set");
    expect(value(rows, "18+")).toBe("No");
    expect(value(rows, "Series")).toBe("None");
  });

  it("names the series with its number, or alone; a gone series is None; unreadable says so", () => {
    const series = (book: object, seriesTitle: string | null | undefined) =>
      adminBookDetailRows({ book: { ...base, ...book }, aiUsed: null, seriesTitle, contributors: [] }).find((r) => r.label === "Series");
    expect(series({ series_id: "s1", series_position: 2 }, "Trilogjia")?.value).toBe("Trilogjia, book 2");
    expect(series({ series_id: "s1", series_position: null }, "Trilogjia")?.value).toBe("Trilogjia");
    expect(series({ series_id: "s1" }, null)?.value).toBe("None");
    expect(series({ series_id: null }, "Trilogjia")?.value).toBe("None");
    expect(series({ series_id: "s1" }, undefined)).toEqual({ label: "Series", value: "Couldn’t load the series.", unreadable: true });
  });

  it("lists contributors with their role, or says they couldn't be read", () => {
    const of = (contributors: { name: string; role: string }[] | undefined) =>
      adminBookDetailRows({ book: base, aiUsed: null, seriesTitle: null, contributors }).find((r) => r.label === "Contributors");
    expect(of([{ name: "A", role: "Editor" }, { name: "B", role: "Co-Author" }])?.value).toBe("A (Editor), B (Co-Author)");
    expect(of([])?.value).toBe("None");
    expect(of(undefined)?.unreadable).toBe(true);
  });

  it("uses Categories for more than one, and shows the reading age with a plus", () => {
    const rows = adminBookDetailRows({
      book: { ...base, categories: ["Romancë", "Thriller", "Romancë"], reading_age_min: 12 },
      aiUsed: null,
      seriesTitle: null,
      contributors: [],
    });
    expect(value(rows, "Categories")).toBe("Romancë, Thriller");
    expect(value(rows, "Reading age")).toBe("12+");
  });

  it("LBN (lbnq8 a): shows the book's LBN right after ISBN", () => {
    const rows = adminBookDetailRows({
      book: { ...base, isbn: "978-3-16-148410-0", lbn: "LE7K4M9X2D" },
      aiUsed: null,
      seriesTitle: null,
      contributors: [],
    });
    const labels = rows.map((r) => r.label);
    expect(labels.indexOf("LBN")).toBe(labels.indexOf("ISBN") + 1);
    expect(value(rows, "LBN")).toBe("LE7K4M9X2D");
    expect(value(adminBookDetailRows({ book: base, aiUsed: null, seriesTitle: null, contributors: [] }), "LBN")).toBe("Not set");
  });
});

// BD16 P3: pre-orders in the books list, the eyebrow and the approval.
describe("BD16 P3: pre-orders", () => {
  it("has its own filter and label", async () => {
    const { parseBooksFilter, bookStateLabel, booksListHref } = await import("./book-admin-logic");
    expect(parseBooksFilter("preorder")).toBe("preorder");
    expect(booksListHref("preorder", "")).toBe("/admin/books?status=preorder");
    expect(bookStateLabel("preorder", false, true)).toBe("Pre-order");
    expect(bookStateLabel("preorder", true)).toBe("Taken down");
  });

  it("the eyebrow says the day and the price", async () => {
    const { describeBookEyebrow } = await import("./book-admin-logic");
    expect(describeBookEyebrow({ status: "preorder", price_all: 0, release_date: "2026-12-12" }, false)).toBe(
      "Pre-order · comes out 12 Dec 2026 · Free",
    );
    expect(describeBookEyebrow({ status: "preorder", price_all: 499, release_date: "2026-12-12" }, false, true)).toBe(
      "Pre-order · comes out 12 Dec 2026 · Paid · 499 lekë",
    );
  });

  it("validateApproveForm: no file, no file box; the three-key checklist", async () => {
    const { validateApproveForm, APPROVED_NO_FILE_CHECKLIST } = await import("./book-admin-logic");
    const f = new FormData();
    for (const [k, v] of Object.entries({
      reviewId: "55555555-5555-4555-8555-555555555555",
      bookId: "22222222-2222-4222-8222-222222222222",
      filePath: "",
      cover_is_fine: "on",
      rights_ok: "on",
    }))
      f.set(k, v);
    const result = validateApproveForm(f);
    expect(result.ok && result.checklist).toEqual(APPROVED_NO_FILE_CHECKLIST);
    expect(Object.keys(APPROVED_NO_FILE_CHECKLIST).sort()).toEqual(["cover_is_fine", "not_someone_elses_work", "rights_declared"]);
  });

  it("approvalOutcome", async () => {
    const { approvalOutcome } = await import("./book-admin-logic");
    const o = (beforeStatus: string, afterStatus: string | null, firstPublication = false, beforeFilePath: string | null = null, approvedFilePath: string | null = "f") =>
      approvalOutcome({ beforeStatus, afterStatus, firstPublication, beforeFilePath, approvedFilePath });
    expect(o("draft", "preorder")).toBe("listed");
    expect(o("draft", "published", true)).toBe("published");
    expect(o("draft", null, true)).toBe("published");
    // Audit r1 N1: a failed re-read after a listing approval is still a listing.
    expect(approvalOutcome({ beforeStatus: "draft", afterStatus: null, firstPublication: false, beforeFilePath: null, approvedFilePath: null, beforeReleaseDate: "2026-12-12" })).toBe("listed");
    expect(approvalOutcome({ beforeStatus: "draft", afterStatus: null, firstPublication: false, beforeFilePath: "f", approvedFilePath: "f", beforeReleaseDate: null })).toBe("published");
    expect(o("preorder", "preorder")).toBe("final_file");
    expect(o("preorder", "published")).toBe("released");
    expect(o("preorder", null, true)).toBe("released");
    expect(o("preorder", "preorder", false, "f", "g")).toBe("preorder_changes");
    expect(o("preorder", "preorder", false, null, null)).toBe("preorder_changes");
    expect(o("published", "published")).toBe("live_changes");
  });
});
