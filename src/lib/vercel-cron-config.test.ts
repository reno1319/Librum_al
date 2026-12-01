import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PAYOUT_CYCLE_CRON_EXPRESSION } from "./payout-cycle";

// LEDGER-1E-D-G: vercel.json is static JSON, not code -- it cannot
// import PAYOUT_CYCLE_CRON_EXPRESSION from payout-cycle.ts, so the two
// are kept in sync manually. This test is the regression guard on that
// manual sync: it reads the real vercel.json directly (same technique
// already used by src/app/api/internal/payouts/run/route.test.ts's own
// source-guard tests) and locks in the cron entries structurally,
// rather than inventing a new config-testing framework for one file.
function readVercelConfig(): { regions?: string[]; crons: { path: string; schedule: string }[] } {
  const raw = readFileSync(path.join(process.cwd(), "vercel.json"), "utf8");
  return JSON.parse(raw);
}

describe("vercel.json cron configuration", () => {
  // STRIPE REMOVAL (pipeline item 10): the daily Stripe
  // reconcile-transfer-reversals cron and its route are gone.
  it("no longer registers the retired Stripe reconciliation cron", () => {
    const config = readVercelConfig();
    expect(config.crons.map((cron) => cron.path)).not.toContain(
      "/api/internal/reconcile-transfer-reversals",
    );
  });

  it("registers the payout scheduler cron with the exact approved schedule", () => {
    const config = readVercelConfig();
    const payout = config.crons.find((cron) => cron.path === "/api/internal/payouts/run");
    expect(payout).toBeDefined();
    expect(payout?.schedule).toBe("0 6 5 * *");
  });

  it("the payout cron schedule matches PAYOUT_CYCLE_CRON_EXPRESSION exactly (single source of truth)", () => {
    const config = readVercelConfig();
    const payout = config.crons.find((cron) => cron.path === "/api/internal/payouts/run");
    expect(payout?.schedule).toBe(PAYOUT_CYCLE_CRON_EXPRESSION);
  });

  it("contains exactly six cron entries -- payouts, the BD5 clean-up, the two BD16 pre-order runs, DEL's account deletions and the review emails", () => {
    const config = readVercelConfig();
    expect(config.crons).toHaveLength(6);
  });

  // REVIEW-EMAILS (idea 34): the "please review" emails, daily at 09:00
  // UTC (10:00 or 11:00 Tirana), clear of the 03:xx and 06-07 runs.
  it("registers the daily review-request email job", () => {
    const config = readVercelConfig();
    const run = config.crons.find((cron) => cron.path === "/api/internal/review-emails/run");
    expect(run?.schedule).toBe("0 9 * * *");
  });

  // DEL: the accounts whose 30 days are over, daily at 03:30 UTC.
  it("registers the daily account-deletion job", () => {
    const config = readVercelConfig();
    const run = config.crons.find((cron) => cron.path === "/api/internal/account-deletions/run");
    expect(run?.schedule).toBe("30 3 * * *");
  });

  // BD16 P5 (PLAN-BD16-r1 §3.5): Vercel crons are UTC and Tirana is
  // UTC+1 or UTC+2, so the job is called at 06:00 and 07:00 UTC and acts
  // only from 08:00 Tirana. The ?at= keeps the two paths distinct.
  it("registers the pre-order job twice a day, at 06:00 and 07:00 UTC", () => {
    const config = readVercelConfig();
    const runs = config.crons.filter((cron) => cron.path.startsWith("/api/internal/preorders/run"));
    expect(runs.map((cron) => cron.schedule).sort()).toEqual(["0 6 * * *", "0 7 * * *"]);
  });

  // BD5 (W9): daily at 03:00 UTC. Vercel Hobby allows one run a day.
  it("registers the daily temporary-upload clean-up cron", () => {
    const config = readVercelConfig();
    const cleanup = config.crons.find((cron) => cron.path === "/api/internal/tmp-uploads/cleanup");
    expect(cleanup?.schedule).toBe("0 3 * * *");
  });

  it("no cron path appears more than once", () => {
    const config = readVercelConfig();
    const paths = config.crons.map((cron) => cron.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  // B3 (Renato, "2. a"): functions run next to the Production database
  // (Supabase eu-west-3, Paris), not in Vercel's default Washington.
  it("runs functions in Paris (cdg1), next to the Production database", () => {
    expect(readVercelConfig().regions).toEqual(["cdg1"]);
  });
});
