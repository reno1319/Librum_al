import type { AuditAction, AuditTargetType } from "@/lib/types";
import { takedownReasonLabel } from "@/lib/takedown-reasons";

// LIBRUM 2.0 ADMIN-1C PART B: pure, DB/Next.js-free helpers backing the
// audit-list Server primitive in ./actions.ts -- same "extract the
// decision logic so it's directly unit-testable" pattern already
// established by src/app/admin/(protected)/staff/staff-management-logic.ts
// and .../reports/report-review-logic.ts. No /admin/audit UI exists yet
// (Part C's own scope) -- this file exists so that layer has stable,
// tested primitives ready when it's built. URL/query-param PARSING is
// kept separate from these (a future page.tsx's own concern); everything
// here is pure validation/formatting logic only.

// ============================================================
// Known vocabulary -- must stay in sync with migration 042's own
// allow-lists inside list_admin_audit_events() (p_action/p_target_type).
// Deliberately duplicated here, not derived from a shared JSON file or
// similar: this is the same small, explicit, test-guarded duplication
// this schema already accepts between staff_has_permission() and
// ROLE_PERMISSIONS (see staff-permissions.ts's own comment) -- the
// actual safeguard against drift is the RPC boundary tests, not this
// list matching by construction.
// ============================================================

export const AUDIT_ACTIONS: readonly AuditAction[] = [
  "staff.added",
  "staff.role_changed",
  "staff.removed",
  "report.resolved",
  "report.dismissed",
  "refund.review_approved",
  "refund.review_rejected",
  "refund.issuance_submitted",
  "pen_name.links_removed",
  "book.unpublished",
  "book.allowed_again",
  "book.review_approved",
  "book.review_sent_back",
];

export function isValidAuditAction(value: string): value is AuditAction {
  return (AUDIT_ACTIONS as readonly string[]).includes(value);
}

export const AUDIT_TARGET_TYPES: readonly AuditTargetType[] = [
  "staff_members",
  "book_reports",
  "refund_requests",
  "pen_names",
  "books",
];

export function isValidAuditTargetType(value: string): value is AuditTargetType {
  return (AUDIT_TARGET_TYPES as readonly string[]).includes(value);
}

// ============================================================
// Limit clamp -- mirrors list_admin_audit_events()'s own server-side
// clamp exactly (default 25, min 1, max 100). This is a friendly,
// non-authoritative pre-check only, matching every other "TS mirrors the
// RPC's own validation" pair in this codebase (e.g.
// validateAdminNotes()'s 2000-char cap vs review_refund_request()'s own
// check) -- the RPC's own clamp remains the real authority regardless of
// what a caller passes.
// ============================================================

export const AUDIT_LIST_DEFAULT_LIMIT = 25;
export const AUDIT_LIST_MIN_LIMIT = 1;
export const AUDIT_LIST_MAX_LIMIT = 100;

export function clampAuditLimit(raw: number | string | null | undefined): number {
  const parsed = typeof raw === "string" ? Number.parseInt(raw, 10) : raw;
  if (parsed === null || parsed === undefined || !Number.isFinite(parsed)) {
    return AUDIT_LIST_DEFAULT_LIMIT;
  }
  return Math.min(AUDIT_LIST_MAX_LIMIT, Math.max(AUDIT_LIST_MIN_LIMIT, Math.trunc(parsed)));
}

// ============================================================
// Date-range filter validation -- mirrors list_admin_audit_events()'s own
// `p_created_after >= p_created_before` rejection. Accepts any string
// `new Date(...)` can parse (an ISO date/datetime, matching how every
// other date input already round-trips through this app); returns null
// for an absent/empty filter, never throws.
// ============================================================

export type DateFilterValidation = { ok: true; value: string | null } | { ok: false; error: string };

export function validateAuditDateFilter(raw: string | null | undefined): DateFilterValidation {
  if (raw == null || raw.trim().length === 0) {
    return { ok: true, value: null };
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "Enter a valid date." };
  }
  return { ok: true, value: parsed.toISOString() };
}

// ADMIN-1C Part C: the "to" date filter's own endpoint semantics --
// converts a plain date-only "to" value into the EXCLUSIVE upper bound
// list_admin_audit_events()'s own p_created_before parameter expects
// (`aal.created_at < p_created_before`, migration 042). Reuses
// validateAuditDateFilter's own parsing (a date-only "YYYY-MM-DD" string
// parses as UTC midnight per the ECMAScript Date Time String Format
// spec -- deterministic, no server-locale dependency, no timezone claim
// this app can't actually guarantee), then advances exactly one day so
// every event ON the selected "to" date itself is included -- the "from"
// side is already inclusive (>=) at that same UTC midnight, so together
// they give the intuitive "both endpoints included" range a date-range
// picker implies, even though the RPC's own comparison underneath is
// >=/< across adjacent-day boundaries. setUTCDate (not manual millisecond
// math) correctly rolls over month/year boundaries.
export function resolveAuditToDateFilter(raw: string | null | undefined): DateFilterValidation {
  const parsed = validateAuditDateFilter(raw);
  if (!parsed.ok || parsed.value === null) {
    return parsed;
  }
  const nextDay = new Date(parsed.value);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  return { ok: true, value: nextDay.toISOString() };
}

export type DateRangeValidation = { ok: true } | { ok: false; error: string };

// Only meaningful once both individual dates have already parsed
// successfully (validateAuditDateFilter above) -- this only checks their
// RELATIVE order, matching the RPC's own `p_created_after >=
// p_created_before` rejection exactly (an equal pair is also rejected,
// since a zero-width range can never match a row).
export function validateAuditDateRange(
  createdAfter: string | null,
  createdBefore: string | null,
): DateRangeValidation {
  if (createdAfter && createdBefore && createdAfter >= createdBefore) {
    return { ok: false, error: "The start date must be before the end date." };
  }
  return { ok: true };
}

// ============================================================
// Cursor encode/decode -- an opaque, base64url-encoded JSON payload
// carrying only createdAt/id (never anything sensitive -- Part A's own
// "no sensitive data in the cursor" requirement). Decoding NEVER throws:
// any malformed input (bad base64, invalid JSON, wrong shape, a
// non-string/non-uuid-shaped field) resolves to null, which callers
// treat as "no cursor" / "first page" rather than crashing the page.
// ============================================================

export type AuditCursor = { createdAt: string; id: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeAuditCursor(cursor: AuditCursor): string {
  const json = JSON.stringify({ c: cursor.createdAt, i: cursor.id });
  return Buffer.from(json, "utf8").toString("base64url");
}

export function decodeAuditCursor(raw: string | null | undefined): AuditCursor | null {
  if (!raw) return null;
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(json);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "c" in parsed &&
      "i" in parsed &&
      typeof (parsed as { c: unknown }).c === "string" &&
      typeof (parsed as { i: unknown }).i === "string"
    ) {
      const createdAt = (parsed as { c: string }).c;
      const id = (parsed as { i: string }).i;
      if (Number.isNaN(new Date(createdAt).getTime()) || !UUID_PATTERN.test(id)) {
        return null;
      }
      return { createdAt, id };
    }
    return null;
  } catch {
    return null;
  }
}

// ============================================================
// Action-label mapping (design brief §25) -- raw database action strings
// are never the primary UI label. Lives here, not in a future page.tsx,
// since it's pure and Part B's own server primitive already needs it for
// error mapping's sibling concerns.
// ============================================================

export const ACTION_LABELS: Record<AuditAction, string> = {
  "staff.added": "Staff member added",
  "staff.role_changed": "Staff role changed",
  "staff.removed": "Staff member removed",
  "report.resolved": "Report resolved",
  "report.dismissed": "Report dismissed",
  "refund.review_approved": "Refund request approved",
  "refund.review_rejected": "Refund request denied",
  "refund.issuance_submitted": "Refund submitted to Stripe",
  "pen_name.links_removed": "Pen name links removed",
  "book.unpublished": "Book unpublished",
  "book.allowed_again": "Book allowed again",
  "book.review_approved": "Book approved",
  "book.review_sent_back": "Book sent back",
};

// al1 a (Renato 12-04): every action the database writes today has a
// name, not only the ones the action filter offers. These are written by
// later migrations (account suspensions, blog, reader reviews, free
// classics, Libraria, sale prices, pre-order emails, the Librum account)
// and are not in AUDIT_ACTIONS, which mirrors the filter the database
// function accepts and so stays as it is (a new filter value would need
// a migration). A name only: details stay as before.
export const MORE_ACTION_LABELS: Readonly<Record<string, string>> = {
  "account.suspended": "Account suspended",
  "account.suspension_lifted": "Account suspension lifted",
  "blog_category.created": "Blog category created",
  "blog_category.updated": "Blog category changed",
  "blog_category.moved": "Blog category moved",
  "blog_category.deleted": "Blog category deleted",
  "blog_post.published": "Blog post published",
  "blog_post.scheduled": "Blog post scheduled",
  "blog_post.schedule_cancelled": "Blog post schedule cancelled",
  "blog_post.unpublished": "Blog post unpublished",
  "blog_post.deleted": "Blog post deleted",
  "review.approved": "Reader review approved",
  "review.rejected": "Reader review rejected",
  "review_name.changed": "Reviewer name changed",
  "review_name.cleared": "Reviewer name cleared",
  "book.pd_edition_set": "Free classic edition set",
  "book.pd_edition_replaced": "Free classic edition replaced",
  "book.only_on_librum_removed": "“Only on Librum” removed",
  "book.sale_set": "Sale saved by staff",
  "book.sale_ended": "Sale ended by staff",
  "libraria.category_buttons_set": "Libraria category buttons saved",
  "libraria.banner_slide_saved": "Libraria banner slide saved",
  "libraria.banner_slide_moved": "Libraria banner slide moved",
  "libraria.banner_slide_deleted": "Libraria banner slide deleted",
  "libraria.reading_pick_saved": "Libraria reading pick saved",
  "libraria.reading_pick_deleted": "Libraria reading pick deleted",
  "preorder_email.handled": "Pre-order email marked handled",
  "preorder_email.send_again": "Pre-order email queued to send again",
  // PUB build 1 (record_librum_staff_action and the account itself).
  "librum.account_created": "Librum account created",
  "librum.book_created": "Librum: book created",
  "librum.book_details_saved": "Librum: book details saved",
  "librum.book_content_saved": "Librum: book content saved",
  "librum.book_pricing_saved": "Librum: book pricing saved",
  "librum.book_sent_for_review": "Librum: book sent for review",
  "librum.book_review_cancelled": "Librum: review request cancelled",
  "librum.book_published": "Librum: book published",
  "librum.book_changes_discarded": "Librum: book changes discarded",
  "librum.book_unpublished": "Librum: book unpublished",
  "librum.book_deleted": "Librum: book deleted",
  "librum.series_created": "Librum: series created",
  "librum.author_name_added": "Librum: author name added",
  "librum.author_name_saved": "Librum: author name saved",
  "librum.preorder_cancelled": "Librum: pre-order cancelled",
  "librum.preorder_date_moved": "Librum: pre-order date moved",
  "librum.sale_saved": "Librum: sale saved",
  "librum.sale_ended": "Librum: sale ended",
  // PUB build 2 (librum_author_* functions, migration 20261205100000).
  "librum.contract_author_added": "Librum: author under contract added",
  "librum.contract_author_saved": "Librum: author's name and email saved",
  "librum.contract_share_set": "Librum: author's share changed",
  "librum.contract_name_linked": "Librum: author name given to an author",
  "librum.contract_name_unlinked": "Librum: author name taken off an author",
  "librum.contract_author_removed": "Librum: author under contract removed",
  "librum.contract_link_sent": "Librum: sales link sent",
};

const UNKNOWN_ACTION_LABEL = "Admin action";

// Never throws on an action string outside the known vocabulary (a
// migration 042+ event this build predates, for instance) -- falls back
// to a safe, generic label rather than surfacing the raw string.
export function getActionLabel(action: string): string {
  if (isValidAuditAction(action)) {
    return ACTION_LABELS[action];
  }
  if (Object.prototype.hasOwnProperty.call(MORE_ACTION_LABELS, action)) {
    return MORE_ACTION_LABELS[action];
  }
  return UNKNOWN_ACTION_LABEL;
}

// ============================================================
// Details formatter (design brief §26) -- renders known metadata shapes
// as a short, safe line. Never dumps raw JSON, for any action, known or
// not -- an unrecognized action returns null (the caller shows nothing
// beyond the action label itself), not a JSON.stringify fallback.
// ============================================================

const STAFF_ROLE_DISPLAY_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  moderator: "Moderator",
  support: "Support",
  editor: "Editor",
};

function displayRole(role: unknown): string {
  if (typeof role === "string" && role in STAFF_ROLE_DISPLAY_LABELS) {
    return STAFF_ROLE_DISPLAY_LABELS[role];
  }
  return "Unknown role";
}

const STATUS_DISPLAY_LABELS: Record<string, string> = {
  open: "Open",
  resolved: "Resolved",
  dismissed: "Dismissed",
  requested: "Pending",
  approved: "Approved",
  rejected: "Denied",
};

function displayStatus(status: unknown): string {
  if (typeof status === "string" && status in STATUS_DISPLAY_LABELS) {
    return STATUS_DISPLAY_LABELS[status];
  }
  return "Unknown";
}

// ADMIN-1C Part C: actor display -- the RPC's own LEFT JOIN to profiles
// (list_admin_audit_events(), migration 042) already resolves
// actor_display_name to null for an actor whose profile row is gone
// (actor_id itself is ON DELETE SET NULL, but even a still-present
// actor_id can outlive its profile in principle) -- this is the single
// place that null becomes a safe, neutral UI label. Never fetches email,
// never queries auth.users, never falls back to the raw UUID: the RPC
// simply doesn't hand this layer anything to fall back to beyond this
// fixed string.
const FORMER_STAFF_ACTOR_LABEL = "Former/deleted staff account";

export function resolveAuditActorDisplay(actorDisplayName: string | null): string {
  return actorDisplayName ?? FORMER_STAFF_ACTOR_LABEL;
}

// ADMIN-1C Part C: target display -- deliberately simple, per the design
// brief's own "no polymorphic database joins" instruction. Derives
// everything from the row's own target_type/target_id alone (already
// present on every AuditEventRow) -- no per-row lookup, so this never
// introduces an N+1 query regardless of how many rows a page renders.
// The short reference is the target_id's own leading UUID group (the 8
// hex characters before its first hyphen) -- deterministic, and long
// enough for an admin to visually cross-reference the same id shown on
// the destination detail page.
const AUDIT_TARGET_TYPE_LABELS: Record<AuditTargetType, string> = {
  staff_members: "Staff member",
  book_reports: "Book report",
  refund_requests: "Refund request",
  pen_names: "Pen name",
  books: "Book",
};

export type AuditTargetDisplay = { label: string; href: string | null };

export function shortAuditTargetRef(targetId: string | null): string {
  if (!targetId) return "unknown";
  return targetId.split("-")[0] || targetId;
}

// ADMIN-1C Part C FINAL PRE-COMMIT UI CORRECTION: the actor filter's own
// synthetic-option fix. A valid ?actor=<uuid> belonging to a former/
// deleted staff member (removed from staff_members, so absent from
// listStaffMembers()'s own roster) is still a legitimate, RPC-accepted
// filter -- list_admin_audit_events() matches admin_audit_log.actor_id
// verbatim, with no notion of "current" staff. Without this, the actor
// <select> would show no option matching that value, silently rendering
// as though "All actors" were selected while results were actually
// filtered -- a real correctness bug (the visible control state
// disagreeing with the active query), not a cosmetic one.
//
// Purely a function of the roster already fetched (staff.view-gated,
// unchanged) and the already-validated actorId already in hand -- no new
// query, no auth.users lookup, no widened permission. Reuses
// shortAuditTargetRef's own "leading UUID group" convention rather than
// inventing a second short-reference format.
export type ActorFilterOption = { value: string; label: string };

export function resolveActorFilterOptions(
  roster: { user_id: string; display_name: string }[],
  activeActorId: string | null,
): ActorFilterOption[] {
  const options: ActorFilterOption[] = roster.map((member) => ({
    value: member.user_id,
    label: member.display_name,
  }));

  const isActiveInRoster = activeActorId != null && roster.some((member) => member.user_id === activeActorId);
  if (activeActorId && !isActiveInRoster) {
    options.push({
      value: activeActorId,
      label: `${FORMER_STAFF_ACTOR_LABEL} · ${shortAuditTargetRef(activeActorId)}`,
    });
  }

  return options;
}

// staff_members intentionally never gets an href -- no individual
// staff-detail route exists in this app (ADMIN-1B never built one, and
// Part C's own brief explicitly says not to invent one here). book_reports
// and refund_requests link to their existing admin detail pages
// (src/app/admin/(protected)/reports/[id]/page.tsx,
// .../refunds/[id]/page.tsx) using target_id directly -- the same id
// those routes already key off of, so no extra lookup is needed to
// confirm the link is valid; a target_id that no longer resolves on the
// destination page is that page's own existing "not found" handling to
// deal with, same as a stale bookmark to either route would already be.
export function resolveAuditTargetDisplay(targetType: string, targetId: string | null): AuditTargetDisplay {
  const shortRef = shortAuditTargetRef(targetId);

  // PUB build 2: an author under contract (not a filter option, so not
  // in AUDIT_TARGET_TYPES): their Admin page.
  if (targetType === "librum_authors") {
    return {
      label: `Librum author · ${shortRef}`,
      href: targetId ? `/admin/librum/contracts/${targetId}` : null,
    };
  }
  if (!isValidAuditTargetType(targetType)) {
    return { label: `Unknown target · ${shortRef}`, href: null };
  }

  const label = `${AUDIT_TARGET_TYPE_LABELS[targetType]} · ${shortRef}`;

  if (targetId && targetType === "book_reports") {
    return { label, href: `/admin/reports/${targetId}` };
  }
  if (targetId && targetType === "refund_requests") {
    return { label, href: `/admin/refunds/${targetId}` };
  }
  // PEN-NAMES-1: a pen name's own Author Page (public, keyed by the pen
  // name id).
  if (targetId && targetType === "pen_names") {
    return { label, href: `/autore/${targetId}` };
  }
  // ADMIN-2-TAKEDOWN: the admin book page (src/app/admin/(protected)/
  // books/[id]/page.tsx).
  if (targetId && targetType === "books") {
    return { label, href: `/admin/books/${targetId}` };
  }
  return { label, href: null };
}

export function formatAuditDetails(action: string, metadata: unknown): string | null {
  const data = typeof metadata === "object" && metadata !== null ? (metadata as Record<string, unknown>) : {};

  switch (action) {
    case "staff.added":
      return `Added as ${displayRole(data.role)}`;
    case "staff.role_changed":
      return `${displayRole(data.old_role)} → ${displayRole(data.new_role)}`;
    case "staff.removed":
      return `Removed (was ${displayRole(data.role)})`;
    case "report.resolved":
    case "report.dismissed":
    case "refund.review_approved":
    case "refund.review_rejected":
      return `${displayStatus(data.old_status)} → ${displayStatus(data.new_status)}`;
    case "refund.issuance_submitted":
      return typeof data.stripe_status === "string" ? `Stripe status: ${data.stripe_status}` : null;
    case "pen_name.links_removed": {
      // Only the count -- the removed addresses themselves are not shown.
      const count = Array.isArray(data.removed_links) ? data.removed_links.length : null;
      return count === null ? null : `${count} ${count === 1 ? "link" : "links"} removed`;
    }
    case "book.unpublished": {
      // The reason's label, the bundles it also unpublished and whether
      // it resolved a report -- never the message (the RPC does not
      // store it here).
      const parts: string[] = [];
      if (typeof data.reason === "string") parts.push(takedownReasonLabel(data.reason));
      const bundles = typeof data.bundles_unpublished === "number" ? data.bundles_unpublished : 0;
      if (bundles > 0) parts.push(`${bundles} ${bundles === 1 ? "bundle" : "bundles"} unpublished`);
      if (typeof data.report_id === "string" && data.report_id) parts.push("report resolved");
      return parts.length > 0 ? parts.join(" · ") : null;
    }
    // ADMIN-3-REVIEW: whether the approval was the book's first
    // publication; a send back shows its reason's label, never the
    // message (the RPC does not store it here).
    case "book.review_approved":
      // BD15 P5b-2: changes to a book that stayed live.
      if (data.live_update === true) return "Live update";
      return data.first_publication === true ? "First publication" : data.first_publication === false ? "Live again" : null;
    case "book.review_sent_back":
      return typeof data.reason === "string" ? takedownReasonLabel(data.reason) : null;
    // PUB build 2: the share in percent (basis points stored).
    case "librum.contract_author_added":
    case "librum.contract_share_set":
      return typeof data.share_bps === "number" && Number.isInteger(data.share_bps)
        ? `Share ${String(data.share_bps / 100).replace(".", ",")}%`
        : null;
    default:
      return null;
  }
}

// ============================================================
// RPC error mapping -- same shape as mapStaffRpcError/mapReviewRpcError.
// ============================================================

export const GENERIC_AUDIT_ERROR_MESSAGE = "Something went wrong. Please try again.";

export const AUDIT_RPC_NOT_AUTHENTICATED_MESSAGE = "not authenticated";

const KNOWN_AUDIT_RPC_ERROR_MESSAGES: Record<string, string> = {
  "not authorized": "You don't have permission to view the audit log.",
  "invalid action filter": "That's not a valid action filter.",
  "invalid target_type filter": "That's not a valid target type filter.",
  "invalid cursor": "That pagination link is no longer valid.",
  "invalid date range": "The start date must be before the end date.",
};

export function mapAuditRpcError(error: { message?: string | null } | null | undefined): string {
  const message = error?.message?.trim();
  if (!message) {
    return GENERIC_AUDIT_ERROR_MESSAGE;
  }
  return KNOWN_AUDIT_RPC_ERROR_MESSAGES[message] ?? GENERIC_AUDIT_ERROR_MESSAGE;
}
