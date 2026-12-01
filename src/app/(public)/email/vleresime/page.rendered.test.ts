import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// REVIEW-EMAILS (rq3 a / rq7 a): the off page shows what the database
// row says, with exactly one button; a bad or unknown link shows only
// the "not valid" line and reads nothing for a malformed token.
let row: unknown = null;
const reads: string[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_col: string, val: string) => ({
          maybeSingle: async () => {
            reads.push(val);
            return { data: row, error: null };
          },
        }),
      }),
    }),
  }),
}));
vi.mock("./actions", () => ({ setReviewEmails: vi.fn() }));

const { default: ReviewEmailsPage } = await import("./page");

const TOKEN = "11111111-1111-4111-8111-111111111111";

async function html(params: Record<string, string>): Promise<string> {
  return renderToStaticMarkup(await ReviewEmailsPage({ searchParams: Promise.resolve(params) }));
}

beforeEach(() => {
  row = null;
  reads.length = 0;
  vi.stubEnv("ALL_CUTOVER_MAINTENANCE_MODE", "");
});

describe("the review emails off page", () => {
  it("asks the reader, with the off button", async () => {
    row = { reader_review_emails_off_at: null, author_review_emails_off_at: "2026-11-30T20:00:00Z" };
    const out = await html({ t: TOKEN, p: "lexues" });
    expect(out).toContain("Email-et për vlerësime");
    expect(out).toContain("Dëshironi të mos merrni më email që ju ftojnë të vlerësoni librat që lexoni?");
    expect(out).toContain("Po, mos m&#x27;i dërgoni më");
    expect(out).toContain('name="off" value="1"');
    expect(out).not.toContain("U krye.");
  });

  it("asks the author in the author's words", async () => {
    row = { reader_review_emails_off_at: null, author_review_emails_off_at: null };
    const out = await html({ t: TOKEN, p: "autor" });
    expect(out).toContain("Dëshironi të mos merrni më email kur lexuesit vlerësojnë librat tuaj?");
  });

  it("after the press: done, with the undo button", async () => {
    row = { reader_review_emails_off_at: "2026-11-30T20:00:00Z", author_review_emails_off_at: null };
    const out = await html({ t: TOKEN, p: "lexues" });
    expect(out).toContain("U krye.");
    expect(out).toContain("Nuk do të merrni më email të tillë.");
    expect(out).toContain("Ndryshova mendje, m&#x27;i dërgoni sërish");
    expect(out).toContain('name="off" value="0"');
  });

  it("an unknown token shows the not-valid line and no button", async () => {
    const out = await html({ t: TOKEN, p: "lexues" });
    expect(out).toContain("Ky link nuk është i vlefshëm. Për ndihmë, na shkruani në support@librum.al.");
    expect(out).not.toContain("<button");
  });

  it("a malformed token or kind reads nothing", async () => {
    for (const params of [{ t: "x", p: "lexues" }, { t: TOKEN, p: "x" }, {}]) {
      const out = await html(params as Record<string, string>);
      expect(out).toContain("Ky link nuk është i vlefshëm.");
    }
    expect(reads).toEqual([]);
  });
});
