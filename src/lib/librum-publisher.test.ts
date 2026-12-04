import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// PUB build 1 part 1: making the Librum account (Owner's button).
const { createLibrumAccount, readLibrumAccount, LIBRUM_ACCOUNT_EMAIL, LIBRUM_ACCOUNT_BAN } = await import(
  "./librum-publisher"
);

const OWNER = "a1111111-1111-4111-8111-111111111111";
const NEW_USER = "b2222222-2222-4222-8222-222222222222";

let accountRows: { profile_id: string }[];
let createAnswer: { data: unknown; error: unknown };
let rpcAnswer: { data: unknown; error: unknown };
let calls: string[];
let createArgs: unknown;

function admin() {
  return {
    from: () => ({
      select: () => ({
        maybeSingle: async () => ({ data: accountRows[0] ?? null, error: null }),
      }),
    }),
    auth: {
      admin: {
        createUser: async (args: unknown) => {
          calls.push("createUser");
          createArgs = args;
          return createAnswer;
        },
        updateUserById: async () => {
          calls.push("updateUserById");
          return { error: null };
        },
        deleteUser: async (id: string) => {
          calls.push(`deleteUser:${id}`);
          return { error: null };
        },
      },
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push(`${fn}:${args.p_profile_id}:${args.p_actor_id}`);
      return rpcAnswer;
    },
  } as never;
}

beforeEach(() => {
  accountRows = [];
  createAnswer = { data: { user: { id: NEW_USER, banned_until: "2125-01-01T00:00:00Z" } }, error: null };
  rpcAnswer = { data: "created", error: null };
  calls = [];
  createArgs = null;
});

describe("createLibrumAccount", () => {
  it("makes a banned auth user for botime@librum.al, then the Librum account", async () => {
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: true, created: true });
    expect(createArgs).toEqual({ email: LIBRUM_ACCOUNT_EMAIL, email_confirm: true, ban_duration: LIBRUM_ACCOUNT_BAN });
    expect(calls).toEqual(["createUser", `create_librum_publisher_account:${NEW_USER}:${OWNER}`]);
  });

  it("sets the ban again when the create call did not keep it", async () => {
    createAnswer = { data: { user: { id: NEW_USER } }, error: null };
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: true, created: true });
    expect(calls).toEqual(["createUser", "updateUserById", `create_librum_publisher_account:${NEW_USER}:${OWNER}`]);
  });

  it("an existing account: nothing is made", async () => {
    accountRows = [{ profile_id: NEW_USER }];
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: true, created: false });
    expect(calls).toEqual([]);
  });

  it("an address already in use is refused, never taken over", async () => {
    createAnswer = { data: { user: null }, error: { code: "email_exists" } };
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: false, reason: "email_taken" });
    expect(calls).toEqual(["createUser"]);
  });

  it("a failed second step removes the new auth user", async () => {
    rpcAnswer = { data: null, error: { code: "P0001" } };
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: false, reason: "failed" });
    expect(calls.at(-1)).toBe(`deleteUser:${NEW_USER}`);
  });

  it("made by another Owner at the same moment: the new auth user is removed", async () => {
    rpcAnswer = { data: "exists", error: null };
    expect(await createLibrumAccount(admin(), OWNER)).toEqual({ ok: true, created: false });
    expect(calls.at(-1)).toBe(`deleteUser:${NEW_USER}`);
  });
});

describe("readLibrumAccount", () => {
  it("reads the one row", async () => {
    accountRows = [{ profile_id: NEW_USER }];
    expect(await readLibrumAccount(admin())).toEqual({ kind: "present", profileId: NEW_USER });
    accountRows = [];
    expect(await readLibrumAccount(admin())).toEqual({ kind: "none" });
  });
});
