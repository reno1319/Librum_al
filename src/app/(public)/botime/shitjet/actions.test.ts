import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 2 (pf1 a): the request page answers the same whether or not
// the email is an author's, whether the hourly limit was reached, and
// even when the database or the email fails, so it never tells anyone
// who Librum's authors are.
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

const mockMaybeSingle = vi.fn();
const mockRpc = vi.fn((_name: string, _args: unknown) => ({ maybeSingle: () => mockMaybeSingle() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mockRpc }) }));
const mockSend = vi.fn((_to: string, _details: unknown) => Promise.resolve(true));
vi.mock("@/lib/librum-author-emails", () => ({
  sendLibrumAuthorSalesLinkEmail: (to: string, details: unknown) => mockSend(to, details),
}));

const { requestLibrumAuthorLinkAction } = await import("./actions");

function form(email: string): FormData {
  const fd = new FormData();
  fd.set("email", email);
  return fd;
}

async function target(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (e) {
    if (e instanceof RedirectSignal) return e.target;
    throw e;
  }
  throw new Error("no redirect");
}

const SAME = "/botime/shitjet?derguar=1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("requestLibrumAuthorLinkAction", () => {
  it("an author's email: a link is emailed to the database's address", async () => {
    mockMaybeSingle.mockResolvedValue({
      data: { code: "a".repeat(64), email: "elira@example.test", name: "Elira", expires_at: "2027-01-04T08:10:00Z" },
      error: null,
    });
    expect(await target(requestLibrumAuthorLinkAction(form(" Elira@Example.test ")))).toBe(SAME);
    expect(mockRpc).toHaveBeenCalledWith("librum_author_request_link", { p_email: "elira@example.test" });
    expect(mockSend).toHaveBeenCalledWith("elira@example.test", {
      name: "Elira",
      code: "a".repeat(64),
      expiresAt: "2027-01-04T08:10:00Z",
    });
  });

  it("not an author (or over the hourly limit): the same reply, no email", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await target(requestLibrumAuthorLinkAction(form("nobody@example.test")))).toBe(SAME);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("a database error: the same reply, no email", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { code: "x" } });
    expect(await target(requestLibrumAuthorLinkAction(form("x@example.test")))).toBe(SAME);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("a thrown error: the same reply", async () => {
    mockMaybeSingle.mockRejectedValue(new Error("down"));
    expect(await target(requestLibrumAuthorLinkAction(form("x@example.test")))).toBe(SAME);
  });

  it("not an email: asks again, never reaches the database", async () => {
    expect(await target(requestLibrumAuthorLinkAction(form("nope")))).toBe("/botime/shitjet?gabim=email");
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
