import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 2 (pf1 a): the email with an author's private sales link.
const mockSend = vi.fn((_to: string, _subject: string, _html: string) => Promise.resolve(true));
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmailChecked: (to: string, subject: string, html: string) => mockSend(to, subject, html),
}));
vi.mock("@/lib/site-url", () => ({ resolveSiteOrigin: () => "https://librum.al" }));

const { librumAuthorSalesLinkEmail, sendLibrumAuthorSalesLinkEmail } = await import("./librum-author-emails");

const CODE = "ab".repeat(32);

beforeEach(() => vi.clearAllMocks());

describe("librumAuthorSalesLinkEmail", () => {
  it("links to the private page with the code, says until when, and where to ask again", () => {
    const { subject, html } = librumAuthorSalesLinkEmail({ name: "Elira", code: CODE, expiresAt: "2027-01-04T08:10:00Z" });
    expect(subject).toBe("Shitjet e librave tuaj në Librum");
    expect(html).toContain(`href="https://librum.al/botime/shitjet/${CODE}"`);
    expect(html).toContain("Lidhja vlen deri më 4 janar 2027.");
    expect(html).toContain("librum.al/botime/shitjet.");
    expect(html).toContain("Mos ia jepni të tjerëve");
  });

  it("escapes the author's name", () => {
    const { html } = librumAuthorSalesLinkEmail({ name: '<img src=x onerror="a">', code: CODE, expiresAt: "2027-01-04T08:10:00Z" });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("sends to the given address and says whether it went", async () => {
    expect(await sendLibrumAuthorSalesLinkEmail("e@example.test", { name: "E", code: CODE, expiresAt: "2027-01-04T08:10:00Z" })).toBe(true);
    expect(mockSend).toHaveBeenCalledWith("e@example.test", "Shitjet e librave tuaj në Librum", expect.stringContaining(CODE));
    mockSend.mockResolvedValueOnce(false);
    expect(await sendLibrumAuthorSalesLinkEmail("e@example.test", { name: "E", code: CODE, expiresAt: "2027-01-04T08:10:00Z" })).toBe(false);
  });
});
