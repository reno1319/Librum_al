import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 2 (pf1 a): the request page answers the same whether or not
// the email is an author's, whether a limit was reached, and even when
// the database or the email fails, so it never tells anyone who Librum's
// authors are. Audit L3: it also takes the same time: the email is sent
// after the answer (after()), and every answer waits for the same
// minimum. fx5 a: once the email is sent the older links stop; if not,
// the new link is dropped.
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

let afterCallbacks: Array<() => Promise<void> | void> = [];
vi.mock("next/server", () => ({
  after: (cb: () => Promise<void> | void) => {
    afterCallbacks.push(cb);
  },
}));

const mockWait = vi.fn((_startedAt: number, _minMs: number) => Promise.resolve());
vi.mock("@/lib/librum-authors", async (orig) => ({
  ...(await orig<typeof import("@/lib/librum-authors")>()),
  waitUntilElapsed: (startedAt: number, minMs: number) => mockWait(startedAt, minMs),
}));

const mockMaybeSingle = vi.fn();
const mockRpc = vi.fn((_name: string, _args: unknown) => ({ maybeSingle: () => mockMaybeSingle() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mockRpc }) }));
const mockSend = vi.fn((_to: string, _details: unknown) => Promise.resolve(true));
const mockSettle = vi.fn((_code: string, _sent: boolean) => Promise.resolve());
vi.mock("@/lib/librum-author-emails", () => ({
  sendLibrumAuthorSalesLinkEmail: (to: string, details: unknown) => mockSend(to, details),
  settleLibrumAuthorLink: (code: string, sent: boolean) => mockSettle(code, sent),
}));

const { requestLibrumAuthorLinkAction } = await import("./actions");
const { LIBRUM_AUTHOR_REQUEST_MIN_MS } = await import("@/lib/librum-authors");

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

async function runAfter() {
  for (const cb of afterCallbacks) await cb();
}

const SAME = "/botime/shitjet?derguar=1";
const LINK = { code: "a".repeat(64), email: "elira@example.test", name: "Elira", expires_at: "2027-01-04T08:10:00Z" };

beforeEach(() => {
  vi.clearAllMocks();
  afterCallbacks = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("requestLibrumAuthorLinkAction", () => {
  it("an author's email: the reply comes first, then the link is emailed to the database's address", async () => {
    mockMaybeSingle.mockResolvedValue({ data: LINK, error: null });
    expect(await target(requestLibrumAuthorLinkAction(form(" Elira@Example.test ")))).toBe(SAME);
    expect(mockRpc).toHaveBeenCalledWith("librum_author_request_link", { p_email: "elira@example.test" });
    // Nothing is sent before the reply.
    expect(mockSend).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(1);
    await runAfter();
    expect(mockSend).toHaveBeenCalledWith("elira@example.test", {
      name: "Elira",
      code: LINK.code,
      expiresAt: LINK.expires_at,
    });
    expect(mockSettle).toHaveBeenCalledWith(LINK.code, true);
  });

  it("the email could not be sent: the new link is dropped, older ones keep working", async () => {
    mockMaybeSingle.mockResolvedValue({ data: LINK, error: null });
    mockSend.mockResolvedValueOnce(false);
    expect(await target(requestLibrumAuthorLinkAction(form("elira@example.test")))).toBe(SAME);
    await runAfter();
    expect(mockSettle).toHaveBeenCalledWith(LINK.code, false);
  });

  it("the email throws: the same, settled as not sent", async () => {
    mockMaybeSingle.mockResolvedValue({ data: LINK, error: null });
    mockSend.mockRejectedValueOnce(new Error("down"));
    expect(await target(requestLibrumAuthorLinkAction(form("elira@example.test")))).toBe(SAME);
    await runAfter();
    expect(mockSettle).toHaveBeenCalledWith(LINK.code, false);
  });

  it("not an author (or over a limit): the same reply, no email", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await target(requestLibrumAuthorLinkAction(form("nobody@example.test")))).toBe(SAME);
    expect(afterCallbacks).toHaveLength(0);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("a database error: the same reply, no email", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { code: "x" } });
    expect(await target(requestLibrumAuthorLinkAction(form("x@example.test")))).toBe(SAME);
    expect(afterCallbacks).toHaveLength(0);
  });

  it("a thrown error: the same reply", async () => {
    mockMaybeSingle.mockRejectedValue(new Error("down"));
    expect(await target(requestLibrumAuthorLinkAction(form("x@example.test")))).toBe(SAME);
  });

  it("every answer to an email waits for the same minimum time, before the reply", async () => {
    const before = Date.now();
    for (const result of [
      { data: LINK, error: null },
      { data: null, error: null },
      { data: null, error: { code: "x" } },
    ]) {
      mockMaybeSingle.mockResolvedValueOnce(result);
      await target(requestLibrumAuthorLinkAction(form("x@example.test")));
    }
    mockMaybeSingle.mockRejectedValueOnce(new Error("down"));
    await target(requestLibrumAuthorLinkAction(form("x@example.test")));
    expect(mockWait).toHaveBeenCalledTimes(4);
    for (const [startedAt, minMs] of mockWait.mock.calls) {
      expect(minMs).toBe(LIBRUM_AUTHOR_REQUEST_MIN_MS);
      expect(startedAt).toBeGreaterThanOrEqual(before);
    }
    expect(LIBRUM_AUTHOR_REQUEST_MIN_MS).toBeGreaterThanOrEqual(1000);
  });

  it("not an email: asks again, never reaches the database", async () => {
    expect(await target(requestLibrumAuthorLinkAction(form("nope")))).toBe("/botime/shitjet?gabim=email");
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
