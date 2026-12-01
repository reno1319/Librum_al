import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveMaintenanceMode } from "@/lib/maintenance-mode";
import { maintenanceHttpResponse } from "@/lib/maintenance-response";
import { runReviewRequestEmails } from "@/lib/review-emails";
import { alertIfCronFailed } from "@/lib/error-alerts";

// REVIEW-EMAILS (idea 34, Renato 11-30 rq1 a): the daily "please
// review this book" emails, called by the Vercel cron in vercel.json
// (GET, "Authorization: Bearer <CRON_SECRET>") at 09:00 UTC. Vercel
// runs crons only on Production deployments. The job itself is
// src/lib/review-emails.ts; this route only authenticates, honours the
// maintenance switch and logs counts (never an account id or address).
//
// Authentication mirrors src/app/api/internal/account-deletions/run/route.ts:
// fail closed without CRON_SECRET, constant-time comparison.

export const maxDuration = 60;

function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) {
    timingSafeEqual(bufferA, bufferA);
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

function authenticate(request: Request): Response | null {
  const configuredSecret = process.env.CRON_SECRET;
  if (!configuredSecret) {
    console.error("review-emails/run: CRON_SECRET is not configured -- refusing all requests");
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !timingSafeEqualStrings(authHeader, `Bearer ${configuredSecret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

async function runJob(request: Request): Promise<Response> {
  const authFailure = authenticate(request);
  if (authFailure) return authFailure;

  if (resolveMaintenanceMode(process.env.ALL_CUTOVER_MAINTENANCE_MODE)) {
    return maintenanceHttpResponse();
  }

  const run = await runReviewRequestEmails(createAdminClient());
  if (!run.ok) {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  console.log("[review-emails] run complete", run.counts);
  return NextResponse.json(run);
}

// ALERTS-2: the cron entrypoint. A failed run (5xx) emails the team
// (src/lib/error-alerts.ts alertIfCronFailed); the response is unchanged.
export async function GET(request: Request): Promise<Response> {
  return alertIfCronFailed("/api/internal/review-emails/run", await runJob(request));
}
