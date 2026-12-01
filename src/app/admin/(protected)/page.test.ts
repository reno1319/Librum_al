import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import type { AuditEventRow, StaffRole } from "@/lib/types";
import { PROTECTED_STAGING_BRANCH, STAGING_SUPABASE_URL } from "@/lib/protected-staging";

// ADMIN-1 (A2 look): the "Today" page. The page is an async Server
// Component, so its returned element tree is rendered to static HTML
// here (no DOM in vitest's node environment) and the HTML is checked
// per role: which tiles, to-do rows and activity show, that only the
// queries a role may run are run, and that no amount ever appears.
const mockRequireStaff = vi.fn(
  (permission: string): Promise<{ userId: string; role: StaffRole }> => {
    void permission;
    return Promise.resolve({ userId: "staff-1", role: "owner" });
  },
);
vi.mock("@/lib/staff", () => ({ requireStaff: (permission: string) => mockRequireStaff(permission) }));

type Rows = { data: unknown[] | null; error: { message: string } | null };
let tableRows: Record<string, Rows> = {};
const queries: { table: string; select: string; filters: [string, unknown][]; order?: [string, unknown] }[] = [];

function makeQuery(table: string) {
  const q = { table, select: "", filters: [] as [string, unknown][], order: undefined as [string, unknown] | undefined };
  queries.push(q);
  const result = () => Promise.resolve(tableRows[table] ?? { data: [], error: null });
  const chain = {
    select(cols: string) {
      q.select = cols;
      return chain;
    },
    eq(col: string, value: unknown) {
      q.filters.push([col, value]);
      return chain;
    },
    in(col: string, value: unknown) {
      q.filters.push([`${col} in`, value]);
      return result();
    },
    order(col: string, opts: unknown) {
      q.order = [col, opts];
      return chain;
    },
    returns() {
      return result();
    },
  };
  return chain;
}
// PEN-NAMES-2 (MF3): reader names come from staff_profile_display_names(),
// never from a profiles read. The rpc double answers from
// tableRows.staff_profile_display_names and records each call.
const rpcCalls: { name: string; args: unknown }[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: () =>
    Promise.resolve({
      from: (table: string) => makeQuery(table),
      rpc: (name: string, args: unknown) => {
        rpcCalls.push({ name, args });
        return Promise.resolve(tableRows[name] ?? { data: [], error: null });
      },
    }),
}));

const mockListAudit = vi.fn(
  (params: { limit?: number }): Promise<{ ok: true; data: AuditEventRow[] } | { ok: false; error: string }> => {
    void params;
    return Promise.resolve({ ok: true, data: [] });
  },
);
vi.mock("./audit/actions", () => ({ listAdminAuditEvents: (p: { limit?: number }) => mockListAudit(p) }));

// ADMIN-2-TAKEDOWN (M2): report titles come from the service-role read
// (a staff session sees published books only). `bookTitles` stands in
// for every book, drafts and taken-down ones included.
let bookTitles: Record<string, string> = {};
const mockReadTitles = vi.fn(
  (ids: readonly string[]): Promise<{ ok: true; titleById: Map<string, string> } | { ok: false }> =>
    Promise.resolve({
      ok: true,
      titleById: new Map(ids.filter((id) => id in bookTitles).map((id) => [id, bookTitles[id]])),
    }),
);
// ADMIN-3-REVIEW (I): books waiting for review (books.review only).
let pendingReviews: {
  items: {
    reviewId: string;
    bookId: string;
    title: string;
    penName: string | null;
    submittedAt: string;
    preorder?: { state: "overdue" | "final_file" | "listing_too_late" | "listing"; releaseDate: string };
  }[];
  total: number;
  overdue?: number;
} | null = { items: [], total: 0 };
const mockReadPendingReviews = vi.fn((limit: number) => {
  void limit;
  return Promise.resolve(pendingReviews);
});
vi.mock("./books/admin-book-reads", () => ({
  readBookTitlesForStaff: (ids: readonly string[]) => mockReadTitles(ids),
  readPendingReviewsForStaff: (limit: number) => mockReadPendingReviews(limit),
}));

// G4: the failed pre-order emails box reads on its own (tested in
// failed-preorder-emails.test.tsx); here only who gets it.
vi.mock("./failed-preorder-emails", () => ({ FailedPreorderEmails: () => "FAILED-EMAILS-BOX" }));
// G4 batch 3: the site totals card reads on its own (site-totals.test.ts).
vi.mock("./site-totals", () => ({ SiteTotals: () => "SITE-TOTALS-CARD" }));

const { default: AdminPage } = await import("./page");

async function renderAs(role: StaffRole, search?: Record<string, string>): Promise<string> {
  mockRequireStaff.mockResolvedValueOnce({ userId: "staff-1", role });
  return renderToStaticMarkup(
    (await AdminPage(search ? { searchParams: Promise.resolve(search) } : undefined)) as ReactElement,
  );
}

const OPEN_REPORT = {
  id: "rep-1",
  created_at: "2026-10-10T08:00:00Z",
  reason: "Copyright infringement",
  book_id: "book-1",
};
const WAITING_REFUND = { id: "ref-1", reader_id: "reader-1", requested_at: "2026-10-12T08:00:00Z" };

describe("AdminPage (Today)", () => {
  beforeEach(() => {
    mockRequireStaff.mockClear();
    mockListAudit.mockClear();
    queries.length = 0;
    rpcCalls.length = 0;
    tableRows = {};
    bookTitles = { "book-1": "Kënga e fundit" };
    mockReadTitles.mockClear();
    pendingReviews = { items: [], total: 0 };
    mockReadPendingReviews.mockClear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-19T09:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("gates on requireStaff('admin.access')", async () => {
    await renderAs("admin");
    expect(mockRequireStaff).toHaveBeenCalledWith("admin.access");
  });

  it("shows today's date (Tirana) and the Today heading", async () => {
    const html = await renderAs("owner");
    expect(html).toContain(">Monday 19 October<");
    expect(html).toMatch(/<h1[^>]*>Today<\/h1>/);
  });

  it("status chips: both Off outside protected staging, labels only", async () => {
    vi.stubEnv("PAID_PUBLISHING_MODE", "controlled_staging_publishing_test");
    vi.stubEnv("PAID_CHECKOUT_MODE", "controlled_staging_checkout_test");
    const html = await renderAs("moderator");
    expect(html).toContain("Paid publishing: <strong>Off</strong>");
    expect(html).toContain("Paid checkout: <strong>Off</strong>");
    expect(html).not.toContain("controlled_staging");
    expect(html).not.toContain("environment_not_permitted");
    expect(html).not.toContain("POK");
  });

  it("status chips: each follows its own resolver's .allowed on protected staging", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", PROTECTED_STAGING_BRANCH);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", STAGING_SUPABASE_URL);
    vi.stubEnv("PAID_PUBLISHING_MODE", "controlled_staging_publishing_test");
    vi.stubEnv("PAID_CHECKOUT_MODE", "");
    const html = await renderAs("support");
    expect(html).toContain("Paid publishing: <strong>On</strong>");
    expect(html).toContain("Paid checkout: <strong>Off</strong>");
    expect(html).not.toContain("controlled_staging");
    expect(html).not.toContain("mode_absent");
  });

  it("owner: both tiles with counts, the merged To do list oldest first, and recent activity", async () => {
    tableRows = {
      book_reports: { data: [OPEN_REPORT], error: null },
      refund_requests: { data: [WAITING_REFUND], error: null },
      staff_profile_display_names: { data: [{ id: "reader-1", display_name: "Arta" }], error: null },
    };
    mockListAudit.mockResolvedValueOnce({
      ok: true,
      data: [
        {
          id: "ev-1",
          actor_id: "staff-1",
          actor_display_name: "Renato",
          action: "report.resolved",
          target_type: "book_reports",
          target_id: "rep-0",
          metadata: {},
          created_at: "2026-10-19T07:41:00Z",
        },
      ],
    });
    const html = await renderAs("owner");

    expect(html).toMatch(/href="\/admin\/reports"[^>]*>.*Open book reports.*>1<.*Oldest: 10 Oct 2026/);
    expect(html).toMatch(/href="\/admin\/refunds"[^>]*>.*Refund requests waiting.*>1<.*Oldest: 12 Oct 2026/);

    // ADMIN-2-TAKEDOWN (E): `<Reason> report on “<Title>”, <relative time>`.
    const reportRow = html.indexOf("Copyright report on “Kënga e fundit”, 9 days ago");
    const refundRow = html.indexOf("Refund request from Arta");
    expect(reportRow).toBeGreaterThan(-1);
    expect(refundRow).toBeGreaterThan(reportRow);
    expect(html).toContain('href="/admin/reports/rep-1"');
    expect(html).toContain('href="/admin/refunds/ref-1"');

    expect(mockListAudit).toHaveBeenCalledWith({ limit: 5 });
    expect(html).toContain("19 Oct, 09:41");
    expect(html).toContain("Renato: Report resolved");
    expect(html).toContain('href="/admin/audit"');
    expect(html).toContain("Full audit log");
  });

  it("counts reports with status open and refunds with status requested only, oldest first, selecting no amount", async () => {
    await renderAs("owner");
    const reports = queries.find((q) => q.table === "book_reports");
    const refunds = queries.find((q) => q.table === "refund_requests");
    expect(reports?.filters).toEqual([["status", "open"]]);
    expect(reports?.order).toEqual(["created_at", { ascending: true }]);
    expect(refunds?.filters).toEqual([["status", "requested"]]);
    expect(refunds?.order).toEqual(["requested_at", { ascending: true }]);
    for (const q of queries) expect(q.select).not.toMatch(/amount|price|cents/);
  });

  it("moderator: only the reports tile; no refunds query, no activity", async () => {
    tableRows = { book_reports: { data: [OPEN_REPORT], error: null } };
    const html = await renderAs("moderator");
    expect(html).toContain("Open book reports");
    expect(html).not.toContain("Refund requests waiting");
    expect(html).not.toContain("Recent activity");
    expect(queries.map((q) => q.table)).not.toContain("refund_requests");
    expect(mockListAudit).not.toHaveBeenCalled();
  });

  it("support: only the refunds tile; no reports query, no activity", async () => {
    tableRows = {
      refund_requests: { data: [WAITING_REFUND], error: null },
      staff_profile_display_names: { data: [], error: null },
    };
    const html = await renderAs("support");
    expect(queries.map((q) => q.table)).not.toContain("profiles");
    expect(rpcCalls).toEqual([{ name: "staff_profile_display_names", args: { p_ids: ["reader-1"] } }]);
    expect(html).toContain("Refund requests waiting");
    expect(html).toContain("Refund request from an unknown reader");
    expect(html).not.toContain("Open book reports");
    expect(html).not.toContain("Recent activity");
    expect(queries.map((q) => q.table)).not.toContain("book_reports");
    expect(mockListAudit).not.toHaveBeenCalled();
  });

  it("reader reviews (BD13, Q5b): a tile for reports.resolve holders only, oldest first; a failed read says so", async () => {
    tableRows = {
      staff_list_pending_reader_reviews: {
        data: [{ updated_at: "2026-10-11T08:00:00Z" }, { updated_at: "2026-10-15T08:00:00Z" }],
        error: null,
      },
    };
    const html = await renderAs("moderator");
    expect(rpcCalls.map((c) => c.name)).toContain("staff_list_pending_reader_reviews");
    expect(html).toMatch(/href="\/admin\/reader-reviews"[^>]*>.*Reader reviews waiting.*>2<.*Oldest: 11 Oct 2026/);

    rpcCalls.length = 0;
    expect(await renderAs("support")).not.toContain("Reader reviews waiting");
    expect(rpcCalls.map((c) => c.name)).not.toContain("staff_list_pending_reader_reviews");

    tableRows = { staff_list_pending_reader_reviews: { data: null, error: { message: "boom" } } };
    const failed = await renderAs("admin");
    expect(failed).toMatch(/Reader reviews waiting.*>—<.*Couldn’t load/);
    expect(failed).toContain("Some items couldn’t be loaded.");
  });

  it("+ New post (dashboard batch 1): only roles with blog.manage, linking to the new-post page", async () => {
    for (const role of ["owner", "admin", "editor"] as const) {
      const html = await renderAs(role);
      expect(html, role).toMatch(/<a [^>]*href="\/admin\/blog\/new"[^>]*>\+ New post<\/a>/);
    }
    for (const role of ["moderator", "support"] as const) {
      const html = await renderAs(role);
      expect(html, role).not.toContain("+ New post");
      expect(html, role).not.toContain('href="/admin/blog/new"');
    }
  });

  // ED1 (Renato 2026-11-30): the Editor's Today is the blog's own.
  it("editor: blog tiles only, no activity, and only the blog_posts read (no queue queries)", async () => {
    const html = await renderAs("editor");
    expect(html).toMatch(/Blog drafts.*>0<.*No drafts/);
    expect(html).toMatch(/Scheduled posts.*>0<.*Nothing scheduled/);
    expect(html).toContain("Nothing waiting.");
    expect(html).not.toContain("Recent activity");
    expect(html).not.toContain("Open book reports");
    expect(queries.map((q) => q.table)).toEqual(["blog_posts"]);
    expect(queries[0].select).toBe("id, title, status, published_at, updated_at");
    expect(mockListAudit).not.toHaveBeenCalled();
  });

  it("editor: scheduled posts going live soon, then drafts, each opening the editor", async () => {
    const now = Date.now();
    const iso = (ms: number) => new Date(now + ms).toISOString();
    tableRows = {
      blog_posts: {
        data: [
          { id: "p-soon", title: "Soon post", status: "published", published_at: iso(2 * 3_600_000), updated_at: iso(-86_400_000) },
          { id: "p-far", title: "Far post", status: "published", published_at: iso(20 * 86_400_000), updated_at: iso(-86_400_000) },
          { id: "p-draft", title: "Draft post", status: "draft", published_at: null, updated_at: iso(-3 * 3_600_000) },
          { id: "p-live", title: "Live post", status: "published", published_at: iso(-86_400_000), updated_at: iso(-86_400_000) },
        ],
        error: null,
      },
    };
    const html = await renderAs("editor");
    expect(html).toMatch(/Blog drafts.*>1<.*1 post not live yet/);
    expect(html).toMatch(/Scheduled posts.*>2<.*Next: /);
    expect(html).toContain('href="/admin/blog/p-soon/edit"');
    expect(html).toContain('href="/admin/blog/p-draft/edit"');
    expect(html).not.toContain("Far post");
    expect(html).not.toContain("Live post");
    expect(html.indexOf("Soon post")).toBeLessThan(html.indexOf("Draft post"));
  });

  it("editor: a failed blog read shows dashes and a warning, never a false zero", async () => {
    tableRows = { blog_posts: { data: null, error: { message: "boom" } } };
    const html = await renderAs("editor");
    expect(html).toMatch(/Blog drafts.*>—<.*Couldn’t load/);
    expect(html).toContain("Blog posts couldn’t be loaded.");
    expect(html).not.toContain("boom");
  });

  it("owner, admin and moderator never read blog posts for Today and get no blog tiles", async () => {
    for (const role of ["owner", "admin", "moderator", "support"] as const) {
      queries.length = 0;
      const html = await renderAs(role);
      expect(queries.map((q) => q.table), role).not.toContain("blog_posts");
      expect(html, role).not.toContain("Blog drafts");
      expect(html, role).not.toContain("Scheduled posts");
    }
  });

  it("empty queues: tiles say 0 and Nothing waiting; To do says Nothing waiting.", async () => {
    const html = await renderAs("admin");
    expect(html).toMatch(/Open book reports.*>0<.*Nothing waiting/);
    expect(html).toMatch(/Refund requests waiting.*>0<.*Nothing waiting/);
    expect(html).toContain("Nothing waiting.");
    expect(html).toContain("No admin actions yet.");
  });

  it("a failed query shows a dash and a warning, never a false zero", async () => {
    tableRows = { book_reports: { data: null, error: { message: "boom" } } };
    const html = await renderAs("moderator");
    expect(html).toMatch(/Open book reports.*>—<.*Couldn’t load/);
    expect(html).toContain("Some items couldn’t be loaded.");
    expect(html).not.toContain("boom");
  });

  it("caps the To do list at five rows", async () => {
    tableRows = {
      book_reports: {
        data: Array.from({ length: 7 }, (_, n) => ({
          id: `r${n}`,
          created_at: `2026-10-0${n + 1}T08:00:00Z`,
          reason: "Other",
          book_id: `b${n}`,
        })),
        error: null,
      },
    };
    const html = await renderAs("moderator");
    expect(html.match(/>Review report</g)).toHaveLength(5);
    expect(html).toMatch(/Open book reports.*>7</);
  });

  // ADMIN-2-TAKEDOWN (M2): a report on a draft or taken-down book still
  // names the book; the title read runs only for roles that see reports,
  // and only for the rows the To do list shows.
  it("names a report's book through the staff title read, never the books embed", async () => {
    tableRows = { book_reports: { data: [OPEN_REPORT], error: null } };
    const html = await renderAs("moderator");
    expect(html).toContain("Copyright report on “Kënga e fundit”, 9 days ago");
    expect(mockReadTitles).toHaveBeenCalledWith(["book-1"]);
    const reportQuery = queries.find((q) => q.table === "book_reports");
    expect(reportQuery?.select).toBe("id, created_at, reason, book_id");
    expect(queries.some((q) => q.table === "books")).toBe(false);
  });

  it("falls back to Book unavailable when the title read fails", async () => {
    tableRows = { book_reports: { data: [OPEN_REPORT], error: null } };
    mockReadTitles.mockResolvedValueOnce({ ok: false });
    const html = await renderAs("moderator");
    expect(html).toContain("Copyright report on “Book unavailable”, 9 days ago");
  });

  it("reads no titles for a role without reports.view", async () => {
    await renderAs("support");
    expect(mockReadTitles).not.toHaveBeenCalledWith(expect.arrayContaining(["book-1"]));
  });

  // ADMIN-3-REVIEW (I)
  it("owner: books waiting for review get a tile and merge into To do oldest first", async () => {
    tableRows = {
      book_reports: { data: [OPEN_REPORT], error: null },
      refund_requests: { data: [], error: null },
    };
    pendingReviews = {
      items: [
        {
          reviewId: "rev-1",
          bookId: "22222222-2222-4222-8222-222222222222",
          title: "Dita e parë",
          penName: "Ana Pena",
          submittedAt: "2026-10-09T08:00:00Z",
        },
      ],
      total: 3,
    };
    const html = await renderAs("owner");
    expect(mockReadPendingReviews).toHaveBeenCalledWith(5);
    expect(html).toMatch(/href="\/admin\/books\?status=in_review"[^>]*>.*Books waiting for review.*>3<.*Oldest: 9 Oct 2026/);
    const reviewRow = html.indexOf("“Dita e parë” by Ana Pena is waiting for review, 10 days ago");
    const reportRow = html.indexOf("Copyright report on “Kënga e fundit”, 9 days ago");
    expect(reviewRow).toBeGreaterThan(-1);
    expect(reportRow).toBeGreaterThan(reviewRow);
    expect(html).toContain("Sent 9 Oct 2026");
    expect(html).toContain('href="/admin/books/22222222-2222-4222-8222-222222222222"');
    expect(html).toContain(">Review book<");
  });

  it("only books.review reads or shows reviews; a failed read says so", async () => {
    tableRows = { book_reports: { data: [], error: null } };
    const moderator = await renderAs("moderator");
    expect(mockReadPendingReviews).not.toHaveBeenCalled();
    expect(moderator).not.toContain("Books waiting for review");

    pendingReviews = null;
    const admin = await renderAs("admin");
    expect(admin).toMatch(/Books waiting for review.*—/);
    expect(admin).toContain("Some items couldn’t be loaded.");
  });

  // BD16 P3: the owner's pre-order run and the overdue tile.
  describe("BD16 P3: pre-orders", () => {
    it("only the owner sees the run box and its result", async () => {
      const owner = await renderAs("owner", { preorderRun: "1.0.2.3.0" });
      expect(owner).toContain("Run the pre-order job now");
      expect(owner).toContain("Pre-order run done: 1 released, 0 moved 30 days later, 2 cancelled, 3 overdue.");
      const admin = await renderAs("admin", { preorderRun: "1.0.2.3.0" });
      expect(admin).not.toContain("Run the pre-order job now");
      expect(admin).not.toContain("Pre-order run done");
    });

    it("a crafted result shows nothing", async () => {
      const html = await renderAs("owner", { preorderRun: "<b>hi</b>" });
      expect(html).not.toContain("Pre-order run done");
      expect(html).not.toContain("hi</b>");
    });

    it("an overdue pre-order gets its tile and leads the To do list", async () => {
      pendingReviews = {
        items: [
          {
            reviewId: "rv-1",
            bookId: "book-9",
            title: "Libri",
            penName: "Pena",
            submittedAt: "2026-10-18T08:00:00Z",
            preorder: { state: "overdue", releaseDate: "2026-10-18" },
          },
        ],
        total: 1,
        overdue: 1,
      };
      const html = await renderAs("admin");
      expect(html).toContain("Pre-orders overdue");
      expect(html).toContain("Pre-order overdue: the final file of “Libri” by Pena is waiting");
    });
  });
  it("G4: the failed pre-order emails box is for Owner and Admin only (people.view)", async () => {
    for (const role of ["owner", "admin"] as const) {
      expect(await renderAs(role)).toContain("FAILED-EMAILS-BOX");
    }
    for (const role of ["moderator", "support", "editor"] as const) {
      expect(await renderAs(role)).not.toContain("FAILED-EMAILS-BOX");
    }
  });

  it("G4 batch 3: site totals are for Owner and Admin only (g4q10 a)", async () => {
    for (const role of ["owner", "admin"] as const) {
      expect(await renderAs(role)).toContain("SITE-TOTALS-CARD");
    }
    for (const role of ["moderator", "support", "editor"] as const) {
      expect(await renderAs(role)).not.toContain("SITE-TOTALS-CARD");
    }
  });
});
