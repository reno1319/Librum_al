import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// PUB build 2 (b2q2 a): an author's Admin page. Owner and Admin see the
// share; only an Owner gets the form to change it. Remove shows only for
// an author with no names. A failed read shows the load error.
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
const mockRequireStaff = vi.fn();
vi.mock("@/lib/staff", () => ({ requireStaff: (p: string) => mockRequireStaff(p) }));
vi.mock("@/lib/librum-publisher", () => ({ readLibrumAccount: () => Promise.resolve({ kind: "present", profileId: "L" }) }));
const mockSales = vi.fn();
vi.mock("@/lib/librum-authors", async (orig) => ({
  ...(await orig<typeof import("@/lib/librum-authors")>()),
  readLibrumAuthorSales: () => mockSales(),
}));

const ID = "c0000000-0000-4000-8000-000000000003";
type Tables = Record<string, { data: unknown; error: unknown }>;
let tables: Tables;

// A chainable stand-in for the service-role query builder: every
// filter returns itself; awaiting gives the table's result.
function builder(name: string) {
  const result = () => tables[name] ?? { data: [], error: null };
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "lte", "order", "limit", "returns"]) b[m] = () => b;
  b.maybeSingle = () => Promise.resolve(result());
  b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
  return b;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: () => Promise.resolve({}) }));
vi.mock("@/lib/staff-display-names", () => ({
  loadStaffDisplayNames: (_c: unknown, ids: string[]) => Promise.resolve(new Map(ids.map((id) => [id, id === "S" ? "Renato" : id]))),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (name: string) => builder(name) }) }));

const { default: Page } = await import("./page");
const { summarizeLibrumAuthorSales } = await import("@/lib/librum-authors");

async function render(): Promise<string> {
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireStaff.mockResolvedValue({ userId: "S", role: "owner" });
  mockSales.mockResolvedValue({ ok: true, totals: summarizeLibrumAuthorSales([]) });
  tables = {
    librum_authors: { data: { id: ID, name: "Elira Shehu", email: "elira@example.test", created_at: "2026-12-05T08:00:00Z" }, error: null },
    librum_author_shares: {
      data: [
        { id: "s2", share_bps: 4000, effective_from: "2026-12-05T08:00:00Z", set_by: "S" },
        { id: "s1", share_bps: 3500, effective_from: "2026-12-01T08:00:00Z", set_by: "S" },
      ],
      error: null,
    },
    librum_author_names: { data: [{ pen_name_id: "n1", librum_author_id: ID }], error: null },
    pen_names: {
      data: [
        { id: "n0", name: "Librum", is_default: true },
        { id: "n1", name: "Elira Shehu", is_default: false },
        { id: "n2", name: "Teuta Lami", is_default: false },
      ],
      error: null,
    },
    librum_author_links: { data: [], error: null },
  };
});

describe("Librum author page", () => {
  it("Owner: share, history and the form to change it", async () => {
    const html = await render();
    expect(mockRequireStaff).toHaveBeenCalledWith("books.review");
    expect(html).toContain("of the price the reader paid");
    expect(html).toContain("New share (%)");
    expect(html).toContain("35%");
    expect(html).toContain("set by Renato");
    expect(html).toContain("No link sent yet.");
    expect(html).toContain("Teuta Lami"); // a free name to give
    expect(html).not.toContain("Remove this author");
  });

  it("Admin: sees the share, no form", async () => {
    mockRequireStaff.mockResolvedValue({ userId: "D", role: "admin" });
    const html = await render();
    expect(html).toContain("40%");
    expect(html).not.toContain("New share (%)");
    expect(html).toContain("Only an Owner can change the share.");
  });

  it("no names: Remove shows", async () => {
    tables.librum_author_names = { data: [], error: null };
    expect(await render()).toContain("Remove this author");
  });

  it("a failed read shows the load error and no forms", async () => {
    tables.librum_author_shares = { data: null, error: { code: "x" } };
    const html = await render();
    expect(html).toContain("Couldn’t read this author.");
    expect(html).not.toContain("Send link");
  });

  it("an unknown author is not found", async () => {
    tables.librum_authors = { data: null, error: null };
    await expect(render()).rejects.toThrow("NOT_FOUND");
  });
});
