import { beforeEach, describe, expect, it, vi } from "vitest";

// REVIEW-EMAILS (idea 34 + X3): the daily reader run, the author email,
// the two email texts (OK-ed by Renato 11-30 20:48Z) and the off link.
const sendEmail = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => {}));
const sendEmailBatch = vi.hoisted(() =>
  vi.fn(async (..._a: unknown[]) => ({ notSent: [] as number[], invalid: [] as number[], unknown: [] as number[] })),
);
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
  sendEmailBatch,
}));
vi.mock("@/lib/site-url", () => ({ resolveSiteOrigin: () => "https://librum.al" }));

const { runReviewRequestEmails, notifyAuthorOfApprovedReview, REVIEW_REQUESTS_PER_DAY } = await import("./review-emails");
const { readerReviewRequestEmail, authorNewReviewEmail } = await import("@/lib/email");
const { parseOffToken, parseReviewEmailKind, reviewEmailsOffUrl, offColumn } = await import("./review-email-settings");

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const BOOK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function fakeAdmin({
  rpc,
  emails = {},
  deleteError = null,
}: {
  rpc: { data: unknown; error: unknown };
  emails?: Record<string, string | null>;
  deleteError?: unknown;
}) {
  const deletes: [string, string][] = [];
  const admin = {
    rpc: vi.fn(async () => rpc),
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => ({ data: { user: emails[id] ? { email: emails[id] } : null } })),
      },
    },
    from: vi.fn((table: string) => {
      expect(table).toBe("review_request_emails");
      const filters: Record<string, string> = {};
      const chain = {
        delete: () => chain,
        eq: (col: string, val: string) => {
          filters[col] = val;
          if (Object.keys(filters).length === 2) {
            deletes.push([filters.user_id, filters.book_id]);
            return Promise.resolve({ error: deleteError });
          }
          return chain;
        },
      };
      return chain;
    }),
  };
  return { admin: admin as never, raw: admin, deletes };
}

function claimed(user: string, token: string | null = T1) {
  return { user_id: user, book_id: BOOK, title: "Fshati", pen_name: "Arben", original_author: null, off_token: token };
}

beforeEach(() => {
  sendEmail.mockClear();
  sendEmailBatch.mockReset();
  sendEmailBatch.mockResolvedValue({ notSent: [], invalid: [], unknown: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runReviewRequestEmails (idea 34)", () => {
  it("claims at most 50 a day and sends one email per claimed reader, permissive", async () => {
    const { admin, raw } = fakeAdmin({
      rpc: { data: [claimed("u1"), claimed("u2", T2)], error: null },
      emails: { u1: "a@test", u2: "b@test" },
    });
    const run = await runReviewRequestEmails(admin);
    expect(REVIEW_REQUESTS_PER_DAY).toBe(50);
    expect(raw.rpc).toHaveBeenCalledWith("claim_review_request_emails", { p_limit: 50 });
    const [messages, options] = sendEmailBatch.mock.calls[0] as [{ to: string; subject: string; html: string }[], unknown];
    expect(options).toEqual({ permissive: true });
    expect(messages.map((m) => m.to)).toEqual(["a@test", "b@test"]);
    expect(messages[0].subject).toBe("Ju pëlqeu «Fshati»?");
    expect(messages[0].html).toContain(`/email/vleresime?t=${T1}&amp;p=lexues`);
    expect(messages[1].html).toContain(`t=${T2}`);
    expect(run).toEqual({ ok: true, counts: { claimed: 2, sent: 2, noAddress: 0, retryTomorrow: 0, unclear: 0 } });
  });

  it("names the original author of a translation, as the book page does", async () => {
    const { admin } = fakeAdmin({
      rpc: { data: [{ ...claimed("u1"), original_author: "Arthur Machen" }], error: null },
      emails: { u1: "a@test" },
    });
    await runReviewRequestEmails(admin);
    const [messages] = sendEmailBatch.mock.calls[0] as [{ html: string }[]];
    expect(messages[0].html).toContain("nga Arthur Machen.");
  });

  it("takes back only the definitely refused ones, so they are asked tomorrow", async () => {
    sendEmailBatch.mockResolvedValue({ notSent: [1], invalid: [0], unknown: [2] });
    const { admin, deletes } = fakeAdmin({
      rpc: { data: [claimed("u1"), claimed("u2"), claimed("u3")], error: null },
      emails: { u1: "a@test", u2: "b@test", u3: "c@test" },
    });
    const run = await runReviewRequestEmails(admin);
    expect(deletes).toEqual([["u2", BOOK]]);
    expect(run).toEqual({ ok: true, counts: { claimed: 3, sent: 0, noAddress: 0, retryTomorrow: 1, unclear: 1 } });
  });

  it("skips an account with no address or no token, keeping it marked", async () => {
    const { admin, deletes } = fakeAdmin({
      rpc: { data: [claimed("u1"), claimed("u2", null), claimed("u3")], error: null },
      emails: { u1: null, u2: "b@test", u3: "c@test" },
    });
    const run = await runReviewRequestEmails(admin);
    const [messages] = sendEmailBatch.mock.calls[0] as [{ to: string }[]];
    expect(messages.map((m) => m.to)).toEqual(["c@test"]);
    expect(deletes).toEqual([]);
    expect(run).toMatchObject({ ok: true, counts: { claimed: 3, sent: 1, noAddress: 2 } });
  });

  it("fails the run (and sends nothing) when the claim fails", async () => {
    const { admin } = fakeAdmin({ rpc: { data: null, error: { code: "XX000" } } });
    expect(await runReviewRequestEmails(admin)).toEqual({ ok: false });
    expect(sendEmailBatch).not.toHaveBeenCalled();
  });
});

describe("notifyAuthorOfApprovedReview (X3)", () => {
  const row = {
    author_id: "a1",
    book_id: BOOK,
    book_title: "Fshati",
    rating: 4,
    review_title: "Titull",
    review_body: "Tekst",
    reviewer_name: "Lexuese",
    off_token: T1,
    send: true,
  };

  it("emails the author once with the whole review and the author off link, reply-to support", async () => {
    const { admin, raw } = fakeAdmin({ rpc: { data: [row], error: null }, emails: { a1: "author@test" } });
    await notifyAuthorOfApprovedReview(admin, "r1");
    expect(raw.rpc).toHaveBeenCalledWith("claim_review_author_email", { p_review_id: "r1" });
    const [to, subject, html, options] = sendEmail.mock.calls[0] as [string, string, string, unknown];
    expect(to).toBe("author@test");
    expect(subject).toBe("Vlerësim i ri për «Fshati»: 4 nga 5 yje");
    expect(html).toContain("Titull");
    expect(html).toContain("Tekst");
    expect(html).toContain("— Lexuese");
    expect(html).toContain(`t=${T1}&amp;p=autor`);
    expect(options).toEqual({ replyTo: "support@librum.al" });
  });

  it.each([
    ["no row (already told, or not approved)", []],
    ["the author turned them off", [{ ...row, send: false }]],
  ])("sends nothing when %s", async (_label, data) => {
    const { admin } = fakeAdmin({ rpc: { data, error: null }, emails: { a1: "author@test" } });
    await notifyAuthorOfApprovedReview(admin, "r1");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing and throws nothing when the claim fails or there is no address", async () => {
    const failed = fakeAdmin({ rpc: { data: null, error: { code: "XX000" } } });
    await expect(notifyAuthorOfApprovedReview(failed.admin, "r1")).resolves.toBeUndefined();
    const noAddress = fakeAdmin({ rpc: { data: [row], error: null }, emails: {} });
    await notifyAuthorOfApprovedReview(noAddress.admin, "r1");
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("the email texts (OK-ed 11-30)", () => {
  it("reader: five star links preselecting 1..5, escaped title and byline, the footer", () => {
    const { subject, html } = readerReviewRequestEmail({
      title: 'A <b>"x"</b>\nline',
      authorName: "Ana & Co",
      bookId: BOOK,
      offUrl: "https://librum.al/email/vleresime?t=x&p=lexues",
    });
    expect(subject).toBe('Ju pëlqeu «A <b>"x"</b> line»?');
    expect(html).toContain("«A &lt;b&gt;&quot;x&quot;&lt;/b&gt;");
    expect(html).toContain("nga Ana &amp; Co.");
    for (let n = 1; n <= 5; n++) expect(html).toContain(`/libra/${BOOK}?yje=${n}#vleresimet`);
    expect(html).toContain("Sa yje i jepni?");
    expect(html).toContain("Për çdo libër ju dërgojmë vetëm një email të tillë.");
    expect(html).toContain("Mos më dërgoni email për vlerësime");
  });

  it("reader: no byline when the book has no author name", () => {
    const { html } = readerReviewRequestEmail({ title: "T", authorName: null, bookId: BOOK, offUrl: "u" });
    expect(html).toContain("librin «T».");
  });

  it("author: stars-only review shows no title, text or empty lines; text keeps its line breaks", () => {
    const starsOnly = authorNewReviewEmail({
      bookTitle: "T",
      bookId: BOOK,
      rating: 2,
      reviewTitle: null,
      reviewBody: "  ",
      reviewerName: null,
      offUrl: "u",
    });
    expect(starsOnly.html).toContain("★★☆☆☆");
    expect(starsOnly.html).not.toContain("<strong>");
    expect(starsOnly.html).not.toContain("— ");
    const withText = authorNewReviewEmail({
      bookTitle: "T",
      bookId: BOOK,
      rating: 5,
      reviewTitle: "<i>t</i>",
      reviewBody: "one\ntwo",
      reviewerName: "N",
      offUrl: "u",
    });
    expect(withText.html).toContain("&lt;i&gt;t&lt;/i&gt;");
    expect(withText.html).toContain("one<br>two");
    expect(withText.html).toContain("na shkruani në support@librum.al");
    expect(withText.html).toContain(`/libra/${BOOK}#vleresimet`);
  });
});

describe("the off link", () => {
  it("accepts only a well-formed token and the two kinds", () => {
    expect(parseOffToken(T1.toUpperCase())).toBe(T1);
    expect(parseOffToken(" x ")).toBeNull();
    expect(parseOffToken(`${T1}'`)).toBeNull();
    expect(parseOffToken(null)).toBeNull();
    expect(parseReviewEmailKind("lexues")).toBe("lexues");
    expect(parseReviewEmailKind("autor")).toBe("autor");
    expect(parseReviewEmailKind("staff")).toBeNull();
    expect(reviewEmailsOffUrl("https://librum.al", T1, "autor")).toBe(`https://librum.al/email/vleresime?t=${T1}&p=autor`);
    expect(offColumn("lexues")).toBe("reader_review_emails_off_at");
    expect(offColumn("autor")).toBe("author_review_emails_off_at");
  });
});
