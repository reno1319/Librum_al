import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 2: Admin > Librum's books > authors under contract. Every
// action checks books.review first, checks the form, then calls one
// database function with the staff member's id. Only an Owner sets a
// share (checked here and again in the database). "Send link" emails the
// address the database returns, never a typed one.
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

const mockRequireStaff = vi.fn((_permission: string) => Promise.resolve({ userId: "staff-1", role: "owner" }));
vi.mock("@/lib/staff", () => ({ requireStaff: (permission: string) => mockRequireStaff(permission) }));

const mockRpc = vi.fn();
const mockMaybeSingle = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (name: string, args: unknown) => {
      const result = mockRpc(name, args);
      return Object.assign(Promise.resolve(result), { maybeSingle: () => mockMaybeSingle(name, args) });
    },
  }),
}));
const mockSendLink = vi.fn((_to: string, _details: unknown) => Promise.resolve(true));
const mockSettle = vi.fn((_code: string, _sent: boolean) => Promise.resolve());
vi.mock("@/lib/librum-author-emails", () => ({
  sendLibrumAuthorSalesLinkEmail: (to: string, details: unknown) => mockSendLink(to, details),
  settleLibrumAuthorLink: (code: string, sent: boolean) => mockSettle(code, sent),
}));

const actions = await import("./actions");
const messages = await import("./messages");

const ID = "c0000000-0000-4000-8000-000000000003";
const NAME_ID = "a0000000-0000-4000-8000-000000000002";
const PAGE = `/admin/librum/contracts/${ID}`;

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

async function target(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (e) {
    if (e instanceof RedirectSignal) return decodeURIComponent(e.target);
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireStaff.mockResolvedValue({ userId: "staff-1", role: "owner" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("addLibrumAuthorAction", () => {
  it("Owner: adds with name, lowercased email and the share in basis points", async () => {
    mockRpc.mockReturnValue({ data: ID, error: null });
    const to = await target(actions.addLibrumAuthorAction(form({ name: "  Elira  Shehu ", email: " Elira@Example.TEST", share: "37,5" })));
    expect(mockRequireStaff).toHaveBeenCalledWith("books.review");
    expect(mockRpc).toHaveBeenCalledWith("librum_author_add", {
      p_actor_id: "staff-1",
      p_name: "Elira Shehu",
      p_email: "elira@example.test",
      p_share_bps: 3750,
    });
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_ADDED}`);
  });

  it("Admin: adds without a share, even if one is typed", async () => {
    mockRequireStaff.mockResolvedValue({ userId: "staff-2", role: "admin" });
    mockRpc.mockReturnValue({ data: ID, error: null });
    await target(actions.addLibrumAuthorAction(form({ name: "X", email: "x@example.test", share: "90" })));
    expect(mockRpc).toHaveBeenCalledWith("librum_author_add", expect.objectContaining({ p_share_bps: null, p_actor_id: "staff-2" }));
  });

  it.each([
    [{ name: "", email: "x@example.test", share: "40" }, messages.LIBRUM_AUTHOR_BAD_NAME],
    [{ name: "X".repeat(121), email: "x@example.test", share: "40" }, messages.LIBRUM_AUTHOR_BAD_NAME],
    [{ name: "X", email: "not-an-email", share: "40" }, messages.LIBRUM_AUTHOR_BAD_EMAIL],
    [{ name: "X", email: "x@example.test", share: "101" }, messages.LIBRUM_AUTHOR_BAD_SHARE],
    [{ name: "X", email: "x@example.test", share: "40,123" }, messages.LIBRUM_AUTHOR_BAD_SHARE],
    [{ name: "X", email: "x@example.test", share: "" }, messages.LIBRUM_AUTHOR_BAD_SHARE],
  ])("refuses a bad form before the database: %o", async (fields, message) => {
    const to = await target(actions.addLibrumAuthorAction(form(fields)));
    expect(to).toBe(`/admin/librum?error=${message}`);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it.each([
    ["LBA01 email already used by another author", messages.LIBRUM_AUTHOR_EMAIL_TAKEN],
    ["LBA02 only an Owner can set a share", messages.LIBRUM_AUTHOR_OWNER_ONLY],
    ["something else", messages.LIBRUM_AUTHOR_FAILED],
  ])("maps the database refusal %s", async (dbMessage, message) => {
    mockRpc.mockReturnValue({ data: null, error: { message: dbMessage } });
    const to = await target(actions.addLibrumAuthorAction(form({ name: "X", email: "x@example.test", share: "40" })));
    expect(to).toBe(`/admin/librum?error=${message}`);
  });
});

describe("setLibrumAuthorShareAction", () => {
  it("Owner: saves the new share", async () => {
    mockRpc.mockReturnValue({ data: null, error: null });
    const to = await target(actions.setLibrumAuthorShareAction(ID, form({ share: "40%" })));
    expect(mockRpc).toHaveBeenCalledWith("librum_author_set_share", { p_actor_id: "staff-1", p_librum_author_id: ID, p_share_bps: 4000 });
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_SHARE_SAVED}`);
  });

  it("Admin: refused before the database", async () => {
    mockRequireStaff.mockResolvedValue({ userId: "staff-2", role: "admin" });
    const to = await target(actions.setLibrumAuthorShareAction(ID, form({ share: "40" })));
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_OWNER_ONLY}`);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("a made-up id never reaches the database", async () => {
    const to = await target(actions.setLibrumAuthorShareAction("x' or 1=1", form({ share: "40" })));
    expect(to).toBe(`/admin/librum?error=${messages.LIBRUM_AUTHOR_FAILED}`);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe("names, save and remove", () => {
  it("gives a name", async () => {
    mockRpc.mockReturnValue({ data: null, error: null });
    const to = await target(actions.linkLibrumAuthorNameAction(ID, form({ pen_name_id: NAME_ID })));
    expect(mockRpc).toHaveBeenCalledWith("librum_author_name_link", { p_actor_id: "staff-1", p_librum_author_id: ID, p_pen_name_id: NAME_ID });
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_NAME_LINKED}`);
  });

  it("a name of another author is LBA03", async () => {
    mockRpc.mockReturnValue({ data: null, error: { message: "LBA03 name belongs to another author" } });
    const to = await target(actions.linkLibrumAuthorNameAction(ID, form({ pen_name_id: NAME_ID })));
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_NAME_TAKEN}`);
  });

  it("takes a name off", async () => {
    mockRpc.mockReturnValue({ data: null, error: null });
    const to = await target(actions.unlinkLibrumAuthorNameAction(ID, NAME_ID));
    expect(mockRpc).toHaveBeenCalledWith("librum_author_name_unlink", { p_actor_id: "staff-1", p_librum_author_id: ID, p_pen_name_id: NAME_ID });
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_NAME_UNLINKED}`);
  });

  it("saves name and email", async () => {
    mockRpc.mockReturnValue({ data: null, error: null });
    const to = await target(actions.saveLibrumAuthorAction(ID, form({ name: "Elira", email: "E@example.test" })));
    expect(mockRpc).toHaveBeenCalledWith("librum_author_save", {
      p_actor_id: "staff-1",
      p_librum_author_id: ID,
      p_name: "Elira",
      p_email: "e@example.test",
    });
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_SAVED}`);
  });

  it("remove: refused while the author has names (LBA04), stays on the author page", async () => {
    mockRpc.mockReturnValue({ data: null, error: { message: "LBA04 author still has names" } });
    const to = await target(actions.removeLibrumAuthorAction(ID));
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_STILL_HAS_NAMES}`);
  });

  it("remove: an author with sales is refused (LBA05)", async () => {
    mockRpc.mockReturnValue({ data: null, error: { message: "LBA05 author has sales" } });
    const to = await target(actions.removeLibrumAuthorAction(ID));
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_HAS_SALES}`);
  });

  it("remove: back to Librum's books", async () => {
    mockRpc.mockReturnValue({ data: null, error: null });
    const to = await target(actions.removeLibrumAuthorAction(ID));
    expect(to).toBe(`/admin/librum?success=${messages.LIBRUM_AUTHOR_REMOVED}`);
  });
});

describe("sendLibrumAuthorLinkAction", () => {
  const LINK = { code: "a".repeat(64), email: "elira@example.test", name: "Elira", expires_at: "2027-01-04T08:10:00Z" };

  it("emails the database's address with the new code", async () => {
    mockMaybeSingle.mockReturnValue({ data: LINK, error: null });
    const to = await target(actions.sendLibrumAuthorLinkAction(ID));
    expect(mockMaybeSingle).toHaveBeenCalledWith("librum_author_new_link", { p_actor_id: "staff-1", p_librum_author_id: ID });
    expect(mockSendLink).toHaveBeenCalledWith("elira@example.test", { name: "Elira", code: LINK.code, expiresAt: LINK.expires_at });
    // fx5 a: only once the email is sent do the older links stop.
    expect(mockSettle).toHaveBeenCalledWith(LINK.code, true);
    expect(mockSendLink.mock.invocationCallOrder[0]).toBeLessThan(mockSettle.mock.invocationCallOrder[0]);
    expect(to).toBe(`${PAGE}?success=${messages.LIBRUM_AUTHOR_LINK_SENT}`);
  });

  it("says so when the email could not be sent", async () => {
    mockMaybeSingle.mockReturnValue({ data: LINK, error: null });
    mockSendLink.mockResolvedValueOnce(false);
    const to = await target(actions.sendLibrumAuthorLinkAction(ID));
    // fx5 a: the unsent link is dropped, the older ones keep working.
    expect(mockSettle).toHaveBeenCalledWith(LINK.code, false);
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_LINK_NOT_SENT}`);
  });

  it("no email when the database refused", async () => {
    mockMaybeSingle.mockReturnValue({ data: null, error: { message: "not authorized" } });
    const to = await target(actions.sendLibrumAuthorLinkAction(ID));
    expect(mockSendLink).not.toHaveBeenCalled();
    expect(mockSettle).not.toHaveBeenCalled();
    expect(to).toBe(`${PAGE}?error=${messages.LIBRUM_AUTHOR_FAILED}`);
  });
});
