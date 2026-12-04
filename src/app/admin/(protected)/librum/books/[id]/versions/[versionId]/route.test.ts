import { beforeEach, describe, expect, it, vi } from "vitest";

// PUB build 1 part 2: "Shkarko" on an earlier file of a Librum book in
// Admin. Owner/Admin only (requireStaff first); the Librum account's own
// book only; a 5-minute signed URL only for a replaced row of this book
// whose key is the book's own; nothing else reaches Storage.

class RedirectSignal extends Error {}
let staffAllowed = true;
vi.mock("@/lib/staff", () => ({
  requireStaff: async (permission: string) => {
    calls.push(["requireStaff", permission]);
    if (!staffAllowed) throw new RedirectSignal("/");
    return { userId: "staff", role: "admin" };
  },
}));

const LIBRUM = "66666666-6666-4666-8666-666666666666";
const OTHER = "77777777-7777-4777-8777-777777777777";
const BOOK = "22222222-2222-4222-8222-222222222222";
const VERSION = "55555555-5555-4555-8555-555555555555";
const FILE = `${LIBRUM}/${BOOK}/0f0e0d0c-0b0a-4908-8706-050403020100.epub`;
const SIGNED = "https://storage.example/signed?token=abc";

type Row = Record<string, unknown>;
let account: Row[];
let books: Row[];
let versions: Row[];
const calls: unknown[][] = [];
const mockSign = vi.fn();

function table(rows: () => Row[]) {
  const filters: [string, unknown][] = [];
  const c = {
    select: () => c,
    eq: (column: string, value: unknown) => (filters.push([column, value]), c),
    maybeSingle: async () => ({ data: rows().find((r) => filters.every(([k, v]) => r[k] === v)) ?? null, error: null }),
  };
  return c;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (name: string) => {
      calls.push(["from", name]);
      if (name === "librum_publisher_account") return table(() => account);
      if (name === "books") return table(() => books);
      if (name === "book_file_versions") return table(() => versions);
      throw new Error(`unexpected table ${name}`);
    },
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: (path: string, seconds: number, options: unknown) => mockSign(bucket, path, seconds, options),
      }),
    },
  }),
}));

const { GET, HEAD } = await import("./route");

function call(id = BOOK, versionId = VERSION) {
  return GET(new Request(`https://librum.example/admin/librum/books/${id}/versions/${versionId}`), {
    params: Promise.resolve({ id, versionId }),
  });
}
const where = (r: Response) => decodeURIComponent((r.headers.get("location") ?? "").replace("https://librum.example", ""));

beforeEach(() => {
  staffAllowed = true;
  account = [{ profile_id: LIBRUM }];
  books = [
    { id: BOOK, author_id: LIBRUM },
    { id: "33333333-3333-4333-8333-333333333333", author_id: OTHER },
  ];
  versions = [{ id: VERSION, book_id: BOOK, file_path: FILE, live_from: "2026-10-05T10:00:00Z", replaced_at: "2026-11-02T10:00:00Z" }];
  calls.length = 0;
  mockSign.mockReset();
  mockSign.mockResolvedValue({ data: { signedUrl: SIGNED }, error: null });
});

describe("PUB part 2: a Librum book's earlier file for staff", () => {
  it("checks the staff member first: nobody else gets anything read", async () => {
    staffAllowed = false;
    await expect(call()).rejects.toBeInstanceOf(RedirectSignal);
    expect(calls).toEqual([["requireStaff", "books.review"]]);
    expect(mockSign).not.toHaveBeenCalled();
  });

  it("signs a replaced file of the Librum book for 5 minutes, never cached", async () => {
    const response = await call();
    expect(response.headers.get("location")).toBe(SIGNED);
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(mockSign).toHaveBeenCalledWith("manuscripts", FILE, 300, { download: true });
  });

  it("another author's book is refused before any version read or signing", async () => {
    const response = await call("33333333-3333-4333-8333-333333333333");
    expect(where(response)).toBe("/admin/librum");
    expect(calls.some((c) => c[1] === "book_file_versions")).toBe(false);
    expect(mockSign).not.toHaveBeenCalled();
  });

  it("a current (not replaced) file or a key that is not the book's own is unavailable", async () => {
    versions[0].replaced_at = null;
    expect(where(await call())).toMatch(/^\/admin\/librum\/books\/.+\/editor\?tab=content&error=/);
    versions[0].replaced_at = "2026-11-02T10:00:00Z";
    versions[0].file_path = `${OTHER}/${BOOK}/0f0e0d0c-0b0a-4908-8706-050403020100.epub`;
    expect(where(await call())).toMatch(/\?tab=content&error=/);
    expect(mockSign).not.toHaveBeenCalled();
  });

  it("no Librum account, or ids that are not uuids: nothing is signed", async () => {
    account = [];
    expect(where(await call())).toMatch(/\?tab=content&error=/);
    expect(where(await call("x", VERSION))).toBe("/admin/librum");
    expect(mockSign).not.toHaveBeenCalled();
  });

  it("HEAD is refused", () => {
    expect(HEAD().status).toBe(405);
  });
});
