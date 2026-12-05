import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_TYPES,
  AUDIT_LIST_DEFAULT_LIMIT,
  AUDIT_LIST_MIN_LIMIT,
  AUDIT_LIST_MAX_LIMIT,
  isValidAuditAction,
  isValidAuditTargetType,
  clampAuditLimit,
  validateAuditDateFilter,
  validateAuditDateRange,
  resolveAuditToDateFilter,
  encodeAuditCursor,
  decodeAuditCursor,
  ACTION_LABELS,
  MORE_ACTION_LABELS,
  getActionLabel,
  formatAuditDetails,
  resolveAuditActorDisplay,
  resolveAuditTargetDisplay,
  resolveActorFilterOptions,
  shortAuditTargetRef,
  mapAuditRpcError,
  GENERIC_AUDIT_ERROR_MESSAGE,
  AUDIT_RPC_NOT_AUTHENTICATED_MESSAGE,
} from "./audit-log-logic";

describe("isValidAuditAction", () => {
  it("accepts every one of the known actions", () => {
    for (const action of AUDIT_ACTIONS) {
      expect(isValidAuditAction(action)).toBe(true);
    }
  });

  it("rejects an unknown action", () => {
    expect(isValidAuditAction("staff.promoted")).toBe(false);
  });

  it("rejects an empty string", () => {
    expect(isValidAuditAction("")).toBe(false);
  });
});

describe("isValidAuditTargetType", () => {
  it("accepts every one of the known target types", () => {
    for (const targetType of AUDIT_TARGET_TYPES) {
      expect(isValidAuditTargetType(targetType)).toBe(true);
    }
  });

  it("rejects an unknown target type", () => {
    expect(isValidAuditTargetType("purchases")).toBe(false);
  });
});

describe("clampAuditLimit", () => {
  it("defaults to 25 for null/undefined", () => {
    expect(clampAuditLimit(null)).toBe(AUDIT_LIST_DEFAULT_LIMIT);
    expect(clampAuditLimit(undefined)).toBe(AUDIT_LIST_DEFAULT_LIMIT);
  });

  it("defaults to 25 for a non-numeric string", () => {
    expect(clampAuditLimit("not-a-number")).toBe(AUDIT_LIST_DEFAULT_LIMIT);
  });

  it("raises anything below the minimum up to 1", () => {
    expect(clampAuditLimit(0)).toBe(AUDIT_LIST_MIN_LIMIT);
    expect(clampAuditLimit(-5)).toBe(AUDIT_LIST_MIN_LIMIT);
  });

  it("caps anything above the maximum to 100", () => {
    expect(clampAuditLimit(500)).toBe(AUDIT_LIST_MAX_LIMIT);
    expect(clampAuditLimit(101)).toBe(AUDIT_LIST_MAX_LIMIT);
  });

  it("passes a valid in-range value through unchanged", () => {
    expect(clampAuditLimit(50)).toBe(50);
    expect(clampAuditLimit("50")).toBe(50);
  });

  it("truncates a fractional value", () => {
    expect(clampAuditLimit(10.9)).toBe(10);
  });
});

describe("validateAuditDateFilter", () => {
  it("returns null for an absent/empty filter", () => {
    expect(validateAuditDateFilter(null)).toEqual({ ok: true, value: null });
    expect(validateAuditDateFilter(undefined)).toEqual({ ok: true, value: null });
    expect(validateAuditDateFilter("")).toEqual({ ok: true, value: null });
    expect(validateAuditDateFilter("   ")).toEqual({ ok: true, value: null });
  });

  it("accepts a valid ISO date and normalizes it", () => {
    const result = validateAuditDateFilter("2026-01-01");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(new Date("2026-01-01").toISOString());
    }
  });

  it("rejects an unparseable date", () => {
    const result = validateAuditDateFilter("not-a-date");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Enter a valid date.");
    }
  });
});

describe("validateAuditDateRange", () => {
  it("passes when only one side is present", () => {
    expect(validateAuditDateRange("2026-01-01T00:00:00.000Z", null)).toEqual({ ok: true });
    expect(validateAuditDateRange(null, "2026-01-01T00:00:00.000Z")).toEqual({ ok: true });
  });

  it("passes when neither side is present", () => {
    expect(validateAuditDateRange(null, null)).toEqual({ ok: true });
  });

  it("passes when after is strictly before before", () => {
    expect(
      validateAuditDateRange("2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
    ).toEqual({ ok: true });
  });

  it("rejects when after is on or after before", () => {
    const equal = validateAuditDateRange("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
    expect(equal.ok).toBe(false);

    const reversed = validateAuditDateRange("2026-01-02T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
    expect(reversed.ok).toBe(false);
  });
});

describe("encodeAuditCursor / decodeAuditCursor", () => {
  const CURSOR = { createdAt: "2026-01-01T00:00:00.000Z", id: "e0000000-0000-0000-0000-000000000001" };

  it("round-trips a valid cursor", () => {
    const encoded = encodeAuditCursor(CURSOR);
    expect(decodeAuditCursor(encoded)).toEqual(CURSOR);
  });

  it("is opaque -- does not contain the raw values as plain substrings", () => {
    const encoded = encodeAuditCursor(CURSOR);
    expect(encoded).not.toContain(CURSOR.createdAt);
    expect(encoded).not.toContain(CURSOR.id);
  });

  it("decodes null/undefined/empty as null (no cursor), never throwing", () => {
    expect(decodeAuditCursor(null)).toBeNull();
    expect(decodeAuditCursor(undefined)).toBeNull();
    expect(decodeAuditCursor("")).toBeNull();
  });

  it("decodes garbage base64 as null, never throwing", () => {
    expect(decodeAuditCursor("not-valid-base64url!!!")).toBeNull();
  });

  it("decodes valid base64url that isn't JSON as null, never throwing", () => {
    const notJson = Buffer.from("this is not json", "utf8").toString("base64url");
    expect(decodeAuditCursor(notJson)).toBeNull();
  });

  it("decodes JSON with the wrong shape as null", () => {
    const wrongShape = Buffer.from(JSON.stringify({ foo: "bar" }), "utf8").toString("base64url");
    expect(decodeAuditCursor(wrongShape)).toBeNull();
  });

  it("decodes an invalid createdAt as null", () => {
    const badDate = Buffer.from(JSON.stringify({ c: "not-a-date", i: CURSOR.id }), "utf8").toString(
      "base64url",
    );
    expect(decodeAuditCursor(badDate)).toBeNull();
  });

  it("decodes a non-UUID-shaped id as null", () => {
    const badId = Buffer.from(JSON.stringify({ c: CURSOR.createdAt, i: "not-a-uuid" }), "utf8").toString(
      "base64url",
    );
    expect(decodeAuditCursor(badId)).toBeNull();
  });

  it("never puts sensitive-looking data in the cursor by construction -- only createdAt/id are ever encoded", () => {
    const encoded = encodeAuditCursor(CURSOR);
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    expect(Object.keys(decoded).sort()).toEqual(["c", "i"]);
  });
});

describe("ACTION_LABELS / getActionLabel", () => {
  it("every known action has a human label, not the raw action string", () => {
    for (const action of AUDIT_ACTIONS) {
      expect(ACTION_LABELS[action]).toBeTruthy();
      expect(ACTION_LABELS[action]).not.toBe(action);
    }
  });

  it("getActionLabel returns the mapped label for a known action", () => {
    expect(getActionLabel("staff.added")).toBe("Staff member added");
    expect(getActionLabel("refund.issuance_submitted")).toBe("Refund submitted to Stripe");
  });

  it("getActionLabel falls back to a safe generic label for an unknown action, never the raw string", () => {
    const label = getActionLabel("something.totally_unknown");
    expect(label).toBe("Admin action");
    expect(label).not.toContain("totally_unknown");
  });

  // al1 a (Renato 12-04): no action the database writes shows as the
  // generic "Admin action". Reads every migration's
  // `insert into public.admin_audit_log` and the Librum action list, so a
  // new action without a name fails here.
  it("every action written to admin_audit_log has its own name", () => {
    const dir = join(__dirname, "..", "..", "..", "..", "..", "supabase", "migrations");
    const written = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, file), "utf8");
      for (const m of sql.matchAll(/insert\s+into\s+(?:public\.)?admin_audit_log\b([^;]*)/gi)) {
        for (const lit of m[1].matchAll(/'([a-z_]+\.[a-z_]+)'/g)) written.add(lit[1]);
      }
      // PUB build 2: the librum_author_* functions write through one helper.
      for (const m of sql.matchAll(/librum_author_audit\([^,]+,\s*'([a-z_]+\.[a-z_]+)'/g)) written.add(m[1]);
    }
    const librumSource = readFileSync(join(__dirname, "..", "..", "..", "..", "lib", "librum-publisher.ts"), "utf8");
    const librumUnion = /export type LibrumStaffAction =([^;]*);/.exec(librumSource)?.[1] ?? "";
    for (const lit of librumUnion.matchAll(/"(librum\.[a-z_]+)"/g)) written.add(lit[1]);
    // Sanity: the scan finds old, new and Librum actions.
    expect(written).toContain("staff.added");
    expect(written).toContain("libraria.banner_slide_saved");
    expect(written).toContain("librum.sale_ended");
    expect(written.size).toBeGreaterThan(55);
    const unnamed = [...written].filter((a) => getActionLabel(a) === "Admin action");
    expect(unnamed).toEqual([]);
    // No name for something nothing writes (a typo would hide here).
    expect(Object.keys(MORE_ACTION_LABELS).filter((a) => !written.has(a))).toEqual([]);
  });

  it("names Librum and other later actions", () => {
    expect(getActionLabel("librum.book_details_saved")).toBe("Librum: book details saved");
    expect(getActionLabel("librum.sale_saved")).toBe("Librum: sale saved");
    expect(getActionLabel("account.suspended")).toBe("Account suspended");
    expect(getActionLabel("libraria.reading_pick_deleted")).toBe("Libraria reading pick deleted");
    // sw1 a (Renato 2026-12-05): "Send again" only puts the email back in
    // line for the next morning send; it is not sent at the click.
    expect(getActionLabel("preorder_email.send_again")).toBe("Pre-order email queued to send again");
    // Never an inherited object key.
    expect(getActionLabel("toString")).toBe("Admin action");
    for (const label of Object.values(MORE_ACTION_LABELS)) expect(label).not.toMatch(/^[a-z_]+\.[a-z_]+$/);
  });
});

describe("formatAuditDetails", () => {
  it("staff.added: shows the granted role", () => {
    expect(formatAuditDetails("staff.added", { role: "support" })).toBe("Added as Support");
  });

  it("staff.role_changed: shows old -> new role", () => {
    expect(formatAuditDetails("staff.role_changed", { old_role: "support", new_role: "moderator" })).toBe(
      "Support → Moderator",
    );
  });

  it("staff.removed: shows the role held at removal", () => {
    expect(formatAuditDetails("staff.removed", { role: "admin" })).toBe("Removed (was Admin)");
  });

  it("report.resolved / report.dismissed: shows old -> new status", () => {
    expect(formatAuditDetails("report.resolved", { old_status: "open", new_status: "resolved" })).toBe(
      "Open → Resolved",
    );
    expect(formatAuditDetails("report.dismissed", { old_status: "open", new_status: "dismissed" })).toBe(
      "Open → Dismissed",
    );
  });

  it("refund.review_approved / refund.review_rejected: shows old -> new status", () => {
    expect(
      formatAuditDetails("refund.review_approved", { old_status: "requested", new_status: "approved" }),
    ).toBe("Pending → Approved");
    expect(
      formatAuditDetails("refund.review_rejected", { old_status: "requested", new_status: "rejected" }),
    ).toBe("Pending → Denied");
  });

  it("refund.issuance_submitted: shows the Stripe status only, never the raw refund id", () => {
    const result = formatAuditDetails("refund.issuance_submitted", {
      stripe_refund_id: "re_abc123",
      stripe_status: "pending",
    });
    expect(result).toBe("Stripe status: pending");
    expect(result).not.toContain("re_abc123");
  });

  it("returns null for an unknown action -- never dumps raw JSON", () => {
    const metadata = { some: "unexpected", shape: 123 };
    const result = formatAuditDetails("something.totally_unknown", metadata);
    expect(result).toBeNull();
  });

  it("never renders raw JSON.stringify output for any known action either", () => {
    for (const action of AUDIT_ACTIONS) {
      const result = formatAuditDetails(action, { a: 1, b: 2, c: 3 });
      if (result !== null) {
        expect(result).not.toMatch(/[{}[\]]/);
      }
    }
  });

  it("handles missing/malformed metadata without throwing", () => {
    expect(() => formatAuditDetails("staff.added", null)).not.toThrow();
    expect(() => formatAuditDetails("staff.added", undefined)).not.toThrow();
    expect(() => formatAuditDetails("staff.added", "not an object")).not.toThrow();
    expect(formatAuditDetails("staff.added", {})).toBe("Added as Unknown role");
  });
});

describe("resolveAuditToDateFilter", () => {
  it("returns null for an absent/empty filter", () => {
    expect(resolveAuditToDateFilter(null)).toEqual({ ok: true, value: null });
    expect(resolveAuditToDateFilter(undefined)).toEqual({ ok: true, value: null });
    expect(resolveAuditToDateFilter("")).toEqual({ ok: true, value: null });
  });

  it("advances a valid date by exactly one UTC day (the exclusive upper bound)", () => {
    const result = resolveAuditToDateFilter("2026-01-15");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(new Date("2026-01-16T00:00:00.000Z").toISOString());
    }
  });

  it("correctly rolls over a month boundary", () => {
    const result = resolveAuditToDateFilter("2026-01-31");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(new Date("2026-02-01T00:00:00.000Z").toISOString());
    }
  });

  it("correctly rolls over a year boundary", () => {
    const result = resolveAuditToDateFilter("2026-12-31");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(new Date("2027-01-01T00:00:00.000Z").toISOString());
    }
  });

  it("propagates the same rejection as validateAuditDateFilter for an unparseable date", () => {
    const result = resolveAuditToDateFilter("not-a-date");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Enter a valid date.");
    }
  });
});

describe("resolveAuditActorDisplay", () => {
  it("returns the display name when present", () => {
    expect(resolveAuditActorDisplay("Renato Kalemi")).toBe("Renato Kalemi");
  });

  it("falls back to a neutral label when the actor is null, never a raw UUID or email", () => {
    expect(resolveAuditActorDisplay(null)).toBe("Former/deleted staff account");
  });
});

describe("shortAuditTargetRef", () => {
  it("returns the leading UUID group before the first hyphen", () => {
    expect(shortAuditTargetRef("f0000000-0000-0000-0000-000000000030")).toBe("f0000000");
  });

  it("returns 'unknown' for a null target id", () => {
    expect(shortAuditTargetRef(null)).toBe("unknown");
  });
});

describe("resolveAuditTargetDisplay", () => {
  it("staff_members: labeled, but never linked -- no staff-detail route exists", () => {
    const result = resolveAuditTargetDisplay("staff_members", "f0000000-0000-0000-0000-000000000006");
    expect(result.label).toBe("Staff member · f0000000");
    expect(result.href).toBeNull();
  });

  it("book_reports: labeled and linked to /admin/reports/<target_id>", () => {
    const result = resolveAuditTargetDisplay("book_reports", "f0000000-0000-0000-0000-000000000020");
    expect(result.label).toBe("Book report · f0000000");
    expect(result.href).toBe("/admin/reports/f0000000-0000-0000-0000-000000000020");
  });

  it("refund_requests: labeled and linked to /admin/refunds/<target_id>", () => {
    const result = resolveAuditTargetDisplay("refund_requests", "f0000000-0000-0000-0000-000000000030");
    expect(result.label).toBe("Refund request · f0000000");
    expect(result.href).toBe("/admin/refunds/f0000000-0000-0000-0000-000000000030");
  });

  it("an unknown target_type gets a safe fallback label and no link, never throwing", () => {
    const result = resolveAuditTargetDisplay("purchases", "f0000000-0000-0000-0000-000000000099");
    expect(result.label).toBe("Unknown target · f0000000");
    expect(result.href).toBeNull();
  });

  it("a null target_id never produces a link, even for a linkable target_type", () => {
    const result = resolveAuditTargetDisplay("book_reports", null);
    expect(result.label).toBe("Book report · unknown");
    expect(result.href).toBeNull();
  });
});

describe("resolveActorFilterOptions", () => {
  const ROSTER = [
    { user_id: "f0000000-0000-0000-0000-000000000001", display_name: "Owner One" },
    { user_id: "f0000000-0000-0000-0000-000000000002", display_name: "Admin Two" },
  ];

  it("no active actor: returns exactly the roster, no synthetic option", () => {
    const options = resolveActorFilterOptions(ROSTER, null);
    expect(options).toEqual([
      { value: "f0000000-0000-0000-0000-000000000001", label: "Owner One" },
      { value: "f0000000-0000-0000-0000-000000000002", label: "Admin Two" },
    ]);
  });

  it("current-staff actor: the matching roster option is returned, no synthetic option added", () => {
    const options = resolveActorFilterOptions(ROSTER, "f0000000-0000-0000-0000-000000000002");
    expect(options).toHaveLength(2);
    expect(options).toContainEqual({
      value: "f0000000-0000-0000-0000-000000000002",
      label: "Admin Two",
    });
  });

  it("former/unknown valid actor UUID: appends one synthetic selected option, preserving the real UUID as its value", () => {
    const formerId = "f0000000-0000-0000-0000-000000000099";
    const options = resolveActorFilterOptions(ROSTER, formerId);

    expect(options).toHaveLength(3);
    const synthetic = options.find((o) => o.value === formerId);
    expect(synthetic).toBeTruthy();
    expect(synthetic?.label).toBe("Former/deleted staff account · f0000000");
  });

  it("the synthetic option's label never contains an email address", () => {
    const formerId = "f0000000-0000-0000-0000-000000000099";
    const options = resolveActorFilterOptions(ROSTER, formerId);
    const synthetic = options.find((o) => o.value === formerId);

    expect(synthetic?.label).not.toContain("@");
  });

  it("an empty roster with a former actor still produces exactly one synthetic option", () => {
    const formerId = "f0000000-0000-0000-0000-000000000099";
    const options = resolveActorFilterOptions([], formerId);
    expect(options).toEqual([
      { value: formerId, label: "Former/deleted staff account · f0000000" },
    ]);
  });

  it("an empty roster with no active actor returns no options at all", () => {
    expect(resolveActorFilterOptions([], null)).toEqual([]);
  });
});

describe("mapAuditRpcError", () => {
  it("maps every known RPC error message to stable, non-leaking copy", () => {
    expect(mapAuditRpcError({ message: "not authorized" })).toBe(
      "You don't have permission to view the audit log.",
    );
    expect(mapAuditRpcError({ message: "invalid action filter" })).toBe(
      "That's not a valid action filter.",
    );
    expect(mapAuditRpcError({ message: "invalid target_type filter" })).toBe(
      "That's not a valid target type filter.",
    );
    expect(mapAuditRpcError({ message: "invalid cursor" })).toBe(
      "That pagination link is no longer valid.",
    );
    expect(mapAuditRpcError({ message: "invalid date range" })).toBe(
      "The start date must be before the end date.",
    );
  });

  it("falls back to the generic message for an unrecognized error", () => {
    expect(mapAuditRpcError({ message: 'relation "public.admin_audit_log" does not exist' })).toBe(
      GENERIC_AUDIT_ERROR_MESSAGE,
    );
  });

  it("never leaks the raw unrecognized message text", () => {
    const mapped = mapAuditRpcError({ message: "duplicate key value violates unique constraint" });
    expect(mapped).not.toContain("duplicate key");
    expect(mapped).not.toContain("constraint");
  });

  it("falls back to the generic message for a null/undefined/empty error", () => {
    expect(mapAuditRpcError(null)).toBe(GENERIC_AUDIT_ERROR_MESSAGE);
    expect(mapAuditRpcError(undefined)).toBe(GENERIC_AUDIT_ERROR_MESSAGE);
    expect(mapAuditRpcError({ message: "" })).toBe(GENERIC_AUDIT_ERROR_MESSAGE);
    expect(mapAuditRpcError({ message: "   " })).toBe(GENERIC_AUDIT_ERROR_MESSAGE);
  });

  it("does not map the 'not authenticated' message -- callers handle that case separately", () => {
    expect(AUDIT_RPC_NOT_AUTHENTICATED_MESSAGE).toBe("not authenticated");
  });
});

// PEN-NAMES-1 r4: staff_remove_pen_name_links writes
// 'pen_name.links_removed' on target 'pen_names'; the filter, label,
// details and target link know it. The database function's own
// allow-list is pinned by supabase/tests/074_pen_names.test.sql.
describe("pen_name.links_removed (PEN-NAMES-1)", () => {
  it("is a filterable action and target type with readable labels", () => {
    expect(isValidAuditAction("pen_name.links_removed")).toBe(true);
    expect(isValidAuditTargetType("pen_names")).toBe(true);
    expect(getActionLabel("pen_name.links_removed")).toBe("Pen name links removed");
  });

  it("details show only how many links were removed, never the addresses", () => {
    const details = formatAuditDetails("pen_name.links_removed", {
      removed_links: ["https://a.example/x", "https://b.example/y"],
    });
    expect(details).toBe("2 links removed");
    expect(formatAuditDetails("pen_name.links_removed", { removed_links: ["https://a.example"] })).toBe("1 link removed");
    expect(formatAuditDetails("pen_name.links_removed", {})).toBeNull();
  });

  it("the target links to the pen name's Author Page", () => {
    const id = "9e000000-0000-4000-8000-0000000000a2";
    expect(resolveAuditTargetDisplay("pen_names", id).href).toBe(`/autore/${id}`);
    expect(resolveAuditTargetDisplay("pen_names", id).label).toMatch(/^Pen name · /);
  });
});

// ADMIN-2-TAKEDOWN: the two new actions and the books target.
describe("book takedown audit events", () => {
  it("labels the actions and links a book to its admin page", () => {
    expect(getActionLabel("book.unpublished")).toBe("Book unpublished");
    expect(getActionLabel("book.allowed_again")).toBe("Book allowed again");
    expect(isValidAuditTargetType("books")).toBe(true);
    const id = "22222222-2222-4222-8222-222222222222";
    expect(resolveAuditTargetDisplay("books", id).href).toBe(`/admin/books/${id}`);
    expect(resolveAuditTargetDisplay("books", id).label).toMatch(/^Book · /);
  });

  it("formats an unpublish as reason · bundles · report", () => {
    expect(
      formatAuditDetails("book.unpublished", {
        reason: "copyright",
        report_id: "11111111-1111-4111-8111-111111111111",
        bundles_unpublished: 2,
        librum_choice_cleared: true,
      }),
    ).toBe("Copyright complaint · 2 bundles unpublished · report resolved");
    expect(
      formatAuditDetails("book.unpublished", { reason: "broken_file", report_id: null, bundles_unpublished: 1 }),
    ).toBe("Wrong or broken file · 1 bundle unpublished");
    expect(formatAuditDetails("book.unpublished", { reason: "other", report_id: null, bundles_unpublished: 0 })).toBe(
      "Other",
    );
    expect(formatAuditDetails("book.allowed_again", {})).toBeNull();
  });
});

// ADMIN-3-REVIEW: approve and send back.
describe("book review audit events", () => {
  it("labels the two actions, which the migration's allow-list also names", () => {
    expect(getActionLabel("book.review_approved")).toBe("Book approved");
    expect(getActionLabel("book.review_sent_back")).toBe("Book sent back");
    expect(AUDIT_ACTIONS).toContain("book.review_approved");
    expect(AUDIT_ACTIONS).toContain("book.review_sent_back");
    const migration = readFileSync(
      join(process.cwd(), "supabase/migrations/20261020120000_book_reviews.sql"),
      "utf8",
    );
    for (const action of AUDIT_ACTIONS) {
      expect(migration).toContain(`'${action}'`);
    }
  });

  it("shows the send-back reason's label and whether an approval was a first publication", () => {
    expect(formatAuditDetails("book.review_sent_back", { reason: "broken_file" })).toBe("Wrong or broken file");
    expect(formatAuditDetails("book.review_sent_back", { reason: "content_rules" })).toBe("Breaks content rules");
    expect(formatAuditDetails("book.review_sent_back", {})).toBeNull();
    expect(formatAuditDetails("book.review_approved", { first_publication: true })).toBe("First publication");
    expect(formatAuditDetails("book.review_approved", { first_publication: false })).toBe("Live again");
    expect(formatAuditDetails("book.review_approved", {})).toBeNull();
    // BD15 P5b-2: changes to a book that stayed live.
    expect(formatAuditDetails("book.review_approved", { first_publication: false, live_update: true })).toBe("Live update");
    expect(formatAuditDetails("book.review_approved", { first_publication: false, live_update: "true" })).toBe("Live again");
  });
});

// PUB build 2: authors under contract.
describe("PUB build 2 audit rows", () => {
  it("labels every librum.contract_* action", async () => {
    const { getActionLabel } = await import("./audit-log-logic");
    for (const action of [
      "librum.contract_author_added",
      "librum.contract_author_saved",
      "librum.contract_share_set",
      "librum.contract_name_linked",
      "librum.contract_name_unlinked",
      "librum.contract_author_removed",
      "librum.contract_link_sent",
    ]) {
      expect(getActionLabel(action)).not.toBe("Admin action");
    }
  });

  it("links an author's row to their Admin page", async () => {
    const { resolveAuditTargetDisplay } = await import("./audit-log-logic");
    expect(resolveAuditTargetDisplay("librum_authors", "c0000000-0000-4000-8000-000000000003")).toEqual({
      label: "Librum author · c0000000",
      href: "/admin/librum/contracts/c0000000-0000-4000-8000-000000000003",
    });
    expect(resolveAuditTargetDisplay("librum_authors", null)).toEqual({ label: "Librum author · unknown", href: null });
  });

  it("shows the share in percent", async () => {
    const { formatAuditDetails } = await import("./audit-log-logic");
    expect(formatAuditDetails("librum.contract_share_set", { share_bps: 3750 })).toBe("Share 37,5%");
    expect(formatAuditDetails("librum.contract_author_added", { share_bps: 4000 })).toBe("Share 40%");
    expect(formatAuditDetails("librum.contract_author_added", { share_bps: null })).toBeNull();
  });
});
