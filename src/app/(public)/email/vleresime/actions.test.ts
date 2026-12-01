import { beforeEach, describe, expect, it, vi } from "vitest";

// REVIEW-EMAILS (rq3 a / rq7 a): the off page's one button. Only a
// well-formed token and kind reach the database, only the chosen
// kind's column changes, and the page is shown again afterwards.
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

const updates: { table: string; values: Record<string, unknown>; col: string; val: string }[] = [];
let updateError: unknown = null;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: (col: string, val: string) => {
          updates.push({ table, values, col, val });
          return Promise.resolve({ error: updateError });
        },
      }),
    }),
  }),
}));

const { setReviewEmails } = await import("./actions");

const TOKEN = "11111111-1111-4111-8111-111111111111";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

async function target(run: Promise<void>): Promise<string> {
  try {
    await run;
  } catch (e) {
    if (e instanceof RedirectSignal) return e.target;
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  updates.length = 0;
  updateError = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setReviewEmails", () => {
  it("turns the reader emails off and shows the page again", async () => {
    const to = await target(setReviewEmails(form({ t: TOKEN, p: "lexues", off: "1" })));
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe("email_preferences");
    expect(Object.keys(updates[0].values)).toEqual(["reader_review_emails_off_at"]);
    expect(typeof updates[0].values.reader_review_emails_off_at).toBe("string");
    expect([updates[0].col, updates[0].val]).toEqual(["off_token", TOKEN]);
    expect(to).toBe(`/email/vleresime?t=${TOKEN}&p=lexues`);
  });

  it("turns the author emails back on (null)", async () => {
    await target(setReviewEmails(form({ t: TOKEN, p: "autor", off: "0" })));
    expect(updates[0].values).toEqual({ author_review_emails_off_at: null });
  });

  it.each([
    [{ t: "nope", p: "lexues", off: "1" }],
    [{ t: TOKEN, p: "staff", off: "1" }],
    [{ p: "lexues", off: "1" }],
  ])("changes nothing for a bad token or kind (%o)", async (fields) => {
    const to = await target(setReviewEmails(form(fields as Record<string, string>)));
    expect(updates).toHaveLength(0);
    expect(to).toBe("/email/vleresime");
  });

  it("shows an error on the page when the update fails", async () => {
    updateError = { code: "XX000" };
    const to = await target(setReviewEmails(form({ t: TOKEN, p: "lexues", off: "1" })));
    expect(to).toBe(`/email/vleresime?t=${TOKEN}&p=lexues&gabim=1`);
  });
});
