import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// PUB build 2: the author's private sales page. A link the database
// doesn't open goes to the request page; a failed read says so and
// shows no numbers.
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
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const mockLink = vi.fn();
const mockSales = vi.fn();
vi.mock("@/lib/librum-authors", async (orig) => ({
  ...(await orig<typeof import("@/lib/librum-authors")>()),
  readLibrumAuthorLink: (_admin: unknown, code: string) => mockLink(code),
  readLibrumAuthorSales: (_admin: unknown, id: string) => mockSales(id),
}));

const { default: Page, metadata } = await import("./page");
const { summarizeLibrumAuthorSales } = await import("@/lib/librum-authors");

const CODE = "a".repeat(64);
const render = async () => renderToStaticMarkup(await Page({ params: Promise.resolve({ code: CODE }) }));

beforeEach(() => vi.clearAllMocks());

describe("author sales page", () => {
  it("never indexed and never sends the address on", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe("no-referrer");
  });

  it("an unknown, old or replaced link goes to the request page", async () => {
    mockLink.mockResolvedValue(null);
    await expect(render()).rejects.toThrow("REDIRECT:/botime/shitjet?skaduar=1");
    expect(mockSales).not.toHaveBeenCalled();
  });

  it("shows the author's share and numbers", async () => {
    mockLink.mockResolvedValue({
      author: { id: "c1", name: "Elira Shehu" },
      share: { share_bps: 4000, effective_from: "2026-12-05T08:00:00Z", set_by_name: null },
      expiresAt: "2027-01-04T08:10:00Z",
    });
    mockSales.mockResolvedValue({
      ok: true,
      totals: summarizeLibrumAuthorSales([
        { book_id: "b1", title: "Kalaja e erës", currency: "ALL", copies_sold: 42, free_copies: 0, sales_minor: 2095800, share_minor: 838320 },
      ]),
    });
    const html = await render();
    expect(mockSales).toHaveBeenCalledWith("c1");
    expect(html).toContain("Përshëndetje, Elira Shehu.");
    expect(html).toContain("40%");
    expect(html).toContain("Kalaja e erës");
    expect(html).toContain("8.383,20 lekë");
    expect(html).toContain("Lidhja vlen deri më 4 janar 2027.");
  });

  it("no share yet says so", async () => {
    mockLink.mockResolvedValue({ author: { id: "c1", name: "E" }, share: null, expiresAt: "2027-01-04T08:10:00Z" });
    mockSales.mockResolvedValue({ ok: true, totals: summarizeLibrumAuthorSales([]) });
    expect(await render()).toContain("Pjesa juaj nuk është vendosur ende.");
  });

  it("a failed read shows no numbers", async () => {
    mockLink.mockResolvedValue({ author: { id: "c1", name: "E" }, share: null, expiresAt: "2027-01-04T08:10:00Z" });
    mockSales.mockResolvedValue({ ok: false });
    const html = await render();
    expect(html).toContain("Shitjet nuk u ngarkuan.");
    expect(html).not.toContain("Kopje të shitura");
  });

  it("a failed link read shows no numbers and reads no sales", async () => {
    mockLink.mockResolvedValue("failed");
    const html = await render();
    expect(html).toContain("Shitjet nuk u ngarkuan.");
    expect(mockSales).not.toHaveBeenCalled();
  });
});
