// 'admin' (see migration 028) is a durable, server-enforced
// marketplace-operator role -- never selectable by a user. It exists on
// Profile.role because a profile row can legitimately have it, but no
// user-facing flow (signup, profile editing) may ever produce it -- see
// SignupRole below and requireAdmin() in src/lib/auth.ts.
export type Role = "author" | "reader" | "admin";

// The subset of Role a user may ever choose for themselves at signup.
// Deliberately narrower than Role so a future edit to the signup form
// that tried to widen its allowed values to include "admin" fails to
// typecheck, rather than silently compiling -- one more layer alongside
// the runtime allowlist in src/app/auth/actions.ts, the database CHECK
// constraint, and handle_new_user()'s own whitelist (migration 028).
export type SignupRole = Extract<Role, "author" | "reader">;

export type Profile = {
  id: string;
  role: Role;
  display_name: string;
  // LIBRUM 2.0 AUTHOR-1A: reader-facing author name / pen name. Null
  // means "not set yet" -- resolve through resolvePublicAuthorName()
  // (src/lib/author-name.ts), never read directly on a public surface.
  public_author_name: string | null;
  bio: string | null;
  avatar_path: string | null;
  created_at: string;
};

// BD16 P1 (migration 20261106120000): "preorder" is a listed book that
// comes out on its release_date. Everything that allows buying,
// downloading, bundles or reviews checks for "published" only.
export type BookStatus = "draft" | "published" | "preorder";

// LIBRUM 2.0 BLOG-1: mirrors migration 047's blog_posts CHECK
// constraints exactly. Only two states -- no scheduled/archived state
// exists yet (see the BLOG-1 design report's own explicit scope
// boundary).
export type BlogPostStatus = "draft" | "published";

// Blog categories patch B (2026-11-19): categories live in the
// blog_categories table (staff can add, rename, reorder and delete
// them), so a post's category is any stored category value. "editorial"
// is a section row in that table but never a post's category (bs1:
// Editorial is the is_editorial tick on top of a real category).
export type BlogCategory = string;

// A /blog section: any blog_categories row, Editorial included.
export type BlogSection = string;

export type BlogPost = {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content_markdown: string;
  cover_image_path: string | null;
  category: BlogCategory;
  is_editorial: boolean;
  // Hidden search words (bs3/bs4): never shown to readers; at least one
  // is needed to publish.
  keywords: string[];
  status: BlogPostStatus;
  featured: boolean;
  seo_title: string | null;
  seo_description: string | null;
  published_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type Book = {
  id: string;
  author_id: string;
  title: string;
  // LIBRUM 2.0 PUBLISHING-UX-1 PART B (migration 044): subtitle,
  // publisher, edition, and original_publication_date are all
  // author-editable, optional, bibliographic metadata -- see
  // migration 044's own comment for exact semantics/constraints.
  subtitle: string | null;
  description: string;
  preview_text: string;
  keywords: string;
  isbn: string | null;
  // A LanguageCode (src/lib/languages.ts) when set, but typed as a
  // plain string here -- same "a row already in the table is a fact
  // that happened" precedent AuditEventRow.action and
  // FinanceCheckoutExceptionRow.reconciliation_reason already
  // establish -- a future addition to LANGUAGES should never require a
  // type change here, and books.language itself carries no DB CHECK
  // (see migration 044's own comment for why).
  language: string | null;
  publisher: string | null;
  edition: string | null;
  // A `date` column -- serializes as a plain "YYYY-MM-DD" string via
  // supabase-js, same as every other date/timestamp field on this type.
  original_publication_date: string | null;
  // BD3 patch 4 (migration 20261101170000): the "Autori origjinal" of a
  // translated or public-domain book, shown as its byline. null = none.
  original_author: string | null;
  // X19 (migration 20261121180000): the translated work's own title.
  original_title?: string | null;
  // LBN (migration 20261124190000): the Librum Book Number, given when
  // the book is created and never changed (src/lib/lbn.ts). Optional
  // only so older fixtures and narrow selects type-check.
  lbn?: string;
  // LR1 patch 2 (migration 20261125150000): on public_books, the
  // author's "only on Librum" tick, false on a public-domain edition (a
  // free classic never qualifies). Optional like lbn.
  only_on_librum?: boolean;
  // P7 sale price (public_books only): set only while a sale is on
  // today (Tirana days); sale_last_ended_at is when the latest sale
  // ended, for the cart's "Oferta mbaroi" note. See src/lib/book-sale.ts.
  sale_price_all?: number | null;
  sale_ends_on?: string | null;
  sale_last_ended_at?: string | null;
  genre: string | null;
  series_id: string | null;
  series_position: number | null;
  // LEGACY. USD minor units, from the retired Stripe Connect regime.
  // Never a lek amount, never the source of a free/paid decision, and
  // never the source of `price_all` -- see that field below.
  price_cents: number;
  // ALL-WIRING-2 (migration 20260921153012): the catalog price in WHOLE
  // ALL. `null` means this row has no authored ALL price and is not
  // purchasable at all -- it is neither free nor paid, and it is never
  // derived from or fallen back to `price_cents`. `0` is explicitly
  // free; every other valid value is 99..100000 (enforced by
  // books_price_all_range_check). Classify it with
  // resolveCatalogPriceState (src/lib/catalog-price.ts), never with a
  // bare `> 0` or `=== 0` comparison.
  price_all: number | null;
  cover_path: string | null;
  file_path: string | null;
  status: BookStatus;
  // System-authoritative: the moment this book first genuinely
  // transitioned from draft to published, set exactly once by
  // performPublish() (src/app/(public)/dashboard/books/actions.ts).
  // Never author-editable, never re-set by an unpublish/republish
  // cycle. null for a book that has never been published.
  published_at: string | null;
  created_at: string;
  updated_at: string;
  // BOOK-PEN-NAME-RIGHTS-CHOICE-1 (migration 20261018091237). Optional
  // because a `select *` before that migration is applied returns rows
  // without it -- same precedent as `display_name?` in author-name.ts.
  // librum_choice_at: when staff picked this book as "Librum's choice",
  // null/undefined = not picked; at most one book at a time.
  // PEN-NAMES-2 (D4): books.pen_name is gone; the byline is the pen name
  // (pen_name_id, embedded as `pen`).
  librum_choice_at?: string | null;
  // PEN-NAMES-1 (migration 20261019184512): the book's pen name
  // (NOT NULL in the database; optional here only so older fixtures and
  // narrow selects type-check). Readers see it through public_pen_names.
  pen_name_id?: string;
  // BD15 P1 (migration 20261103200000). Optional for the same reason as
  // librum_choice_at: older fixtures and narrow selects.
  // categories: 1 to 3 of GENRES (src/lib/genres.ts), the first kept in
  // `genre` by the database; null = none chosen yet.
  categories?: string[] | null;
  // 18+ is a label only (Q5); it forces reading_age_min to 18.
  is_adult?: boolean;
  // "Nga mosha": 3, 6, 9, 12, 14, 16 or 18; null = not set.
  reading_age_min?: number | null;
  // Whole edition number from 1; `edition` (free text) stays read-only.
  edition_number?: number | null;
  // Upload notes C (migration 20261107120000): "Lloji i librit", one of
  // BOOK_TYPES (src/lib/book-types.ts); null = none chosen yet.
  book_type?: string | null;
  // Upload notes D: public_books.word_count, the words of the book's
  // current file (null until counted); shown as "Faqe: N".
  word_count?: number | null;
  // The public-domain work this book is an edition of (set by staff),
  // and whether staff credited the uploader as its editor. The "AI
  // used" answer is never on this type: it lives in the staff-only
  // book_ai_disclosures table.
  // BD15 P7 (migration 20261105180000): without the credit public_books
  // shows pen_name_id as null to everyone, the uploader too (it is
  // books.public_pen_name_id there). On the books table pen_name_id is
  // always the book's own.
  pd_work_id?: string | null;
  pd_editor_credit?: boolean;
  // BD16 P1 (migration 20261106120000). Optional for the same reason as
  // librum_choice_at. release_date: the Tirana day (YYYY-MM-DD) a
  // pre-order comes out (on a draft, the day asked for); the file is due
  // 3 days before. The others are set only by the database's pre-order
  // steps: the first listing time (never changes), the one date move
  // used, how many times the book was listed (at most 2) and the last
  // cancel time.
  release_date?: string | null;
  preorder_listed_at?: string | null;
  preorder_slip_used?: boolean;
  preorder_count?: number;
  preorder_cancelled_at?: string | null;
};

// BOOK-PEN-NAME-RIGHTS-CHOICE-1: one row of public.book_rights_declarations,
// the append-only history of the rights basis an author claimed for a
// book. book_id/author_id become null when the book/account is deleted;
// the title, name and sentence are copies taken at the moment of
// choosing. The current choice is the newest row for the book.
// BD3 patch 3 (Renato 1 Nov, 2a): "public_domain_original" -- the
// original work is in the public domain, the translation is the
// author's own (or they have the translator's permission).
export type RightsBasis = "own_rights" | "public_domain" | "public_domain_original";

export type BookRightsDeclaration = {
  id: string;
  book_id: string | null;
  book_title: string;
  author_id: string | null;
  author_public_name: string;
  basis: RightsBasis;
  statement_version: string;
  statement_text: string;
  declared_at: string;
  // PEN-NAMES-1 (16a): the book's pen name; null on older rows.
  pen_name?: string | null;
};

// PEN-NAMES-2: the rows readers and signed-out visitors get, from the
// public views (public_books, public_series, public_bundles,
// public_reviews). None has an account column, so a public page typed
// with them cannot read or render one: TypeScript rejects author_id,
// file_path or reader_id there.
export type PublicBook = Omit<Book, "author_id" | "file_path">;

export type Review = {
  id: string;
  book_id: string;
  reader_id: string;
  rating: number;
  body: string;
  created_at: string;
};

export type Series = {
  id: string;
  author_id: string;
  title: string;
  created_at: string;
  // PEN-NAMES-1: every book in a series carries this pen name (11a).
  pen_name_id?: string;
};

// PEN-NAMES-2: public_series -- every series, without the account.
export type PublicSeries = {
  id: string;
  title: string;
  pen_name_id: string;
  created_at: string;
};

// PEN-NAMES-2: public_reviews -- no reader_id. BD13: reviewer_name is
// the account's chosen review name, else null ("Një lexues i Librum");
// never a pen name (it replaces 22a).
export type PublicReview = {
  id: string;
  book_id: string;
  rating: number;
  body: string;
  created_at: string;
  reviewer_name: string | null;
  // BD13: the reviewer paid more than 0 lek for this book and was not
  // refunded (Q7a). Only approved reviews are in the view.
  verified: boolean;
  // BD13: the reviewer's account was an author account when staff
  // approved this review ("Autor në Librum" tag); frozen then, never
  // which pen name.
  reviewer_is_author: boolean;
  // P6 (item 17): the optional title, null when there is none.
  title: string | null;
};

export type Contributor = {
  id: string;
  book_id: string;
  name: string;
  role: string;
  created_at: string;
};

export type Bundle = {
  id: string;
  author_id: string;
  title: string;
  description: string;
  // ALL-WIRING-5: LEGACY USD minor units. Typed because the column
  // still exists and still holds historical values, but no bundle
  // catalog surface, author form or publish decision reads it any
  // more -- not as a price, not as a fallback, not as a free/paid
  // signal. The one remaining reader is the dormant
  // create_bundle_checkout_snapshot RPC, which buyBundle never reaches.
  price_cents: number;
  // ALL-WIRING-5: the bundle's catalog price in WHOLE lek, with the same
  // three-way meaning as books.price_all (null = no authored ALL price,
  // 0 = explicitly free, 99..100000 = paid). Classify it only through
  // resolveCatalogPriceState (src/lib/catalog-price.ts).
  price_all: number | null;
  status: BookStatus;
  created_at: string;
  updated_at: string;
  // PEN-NAMES-1: every book in a bundle carries this pen name (11a).
  pen_name_id?: string;
};

// PEN-NAMES-2: public_bundles -- published bundles (and the caller's own
// drafts), without the account.
export type PublicBundle = Omit<Bundle, "author_id">;

export type DiscountCode = {
  id: string;
  author_id: string;
  book_id: string;
  code: string;
  percent_off: number | null;
  // LEGACY USD minor units. `create_book_checkout_intent` refuses an
  // ALL checkout that resolves one of these, returning the
  // `discount_not_applicable` quote status rather than applying a
  // dollar number as if it were lek.
  amount_off_cents: number | null;
  // ALL-WIRING-2: the fixed discount in WHOLE ALL (migration
  // 20260921153012). Typed here because the checkout RPC already reads
  // it; CREATING such a code from the author UI is Patch 3's work.
  amount_off_all: number | null;
  active: boolean;
  expires_at: string | null;
  created_at: string;
  // DISCOUNT-LIMIT-1 (migration 20261027120000): null = no limit.
  max_uses: number | null;
};

// Mirrors refund_requests.status's CHECK constraint (migration 029).
// 'refunded' is only ever reached via the service-role/webhook path --
// no client-facing code in this app can produce it.
export type RefundRequestStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "refunded"
  | "cancelled";

export type RefundRequest = {
  id: string;
  stripe_payment_intent_id: string;
  status: RefundRequestStatus;
  reason: string | null;
  requested_at: string;
};

// Mirrors book_reports.status's CHECK constraint (migration 009,
// unchanged by LAUNCH-FIX-1B MOD-1's migration 039 -- only new columns
// were added, not a new status value).
export type BookReportStatus = "open" | "resolved" | "dismissed";

// Mirrors staff_members.role's CHECK constraint (migration 040, ADMIN-1A).
// A staff role is persisted; permissions are not -- see Permission below
// and src/lib/staff-permissions.ts for the canonical role->permission
// matrix. Distinct from Role above: a profile's Role ('author' | 'reader'
// | 'admin') describes what kind of platform USER someone is, while
// StaffRole describes an entirely separate internal operator grant a
// profile may additionally hold, recorded in staff_members, not profiles.
export type StaffRole = "owner" | "admin" | "editor" | "moderator" | "support";

// Explicit permission identifiers, not vague role checks -- every
// staff-gated authorization decision in this app (TypeScript and SQL
// alike) is expressed in terms of one of these, never a bare role name.
// Kept intentionally small: only permissions with a concrete use in
// current or near-term (ADMIN-1B) admin work exist here -- see the
// ADMIN-1A design brief's own "do not create dozens of speculative
// permissions" instruction.
export type Permission =
  | "admin.access"
  | "reports.view"
  | "reports.resolve"
  | "refunds.view"
  | "refunds.resolve"
  | "staff.view"
  | "staff.manage"
  | "audit.view"
  | "finance.view"
  // LIBRUM 2.0 BLOG-1B: blog.view (read any post, including drafts) and
  // blog.manage (create/edit/publish/unpublish/delete, always through
  // the SECURITY DEFINER RPCs in migration 047 -- see that migration's
  // own header for why blog_posts carries no direct table-level write
  // grant for either permission to act through instead).
  | "blog.view"
  | "blog.manage"
  | "blog.categories"
  // BOOK-PEN-NAME-RIGHTS-CHOICE-1: pick or clear the bookstore's
  // "Librum's choice" book (owner and admin only).
  | "catalog.feature"
  // ADMIN-3-REVIEW: approve or send back a book waiting for review
  // (owner and admin only; SQL staff_has_permission knows it too).
  | "books.review"
  // PEOPLE-1: list and search every account (people.view) and suspend
  // or lift a suspension (people.manage); owner and admin only, and SQL
  // staff_has_permission knows both (migration 20261023090000).
  | "people.view"
  | "people.manage";

// Mirrors list_staff_members()'s exact return shape (migration 041,
// ADMIN-1B Part B) -- the ONLY place a staff member's email is ever
// exposed to application code, resolved server-side by that single
// joined SECURITY DEFINER query (staff_members + profiles + auth.users)
// rather than any per-row auth.admin lookup. Server-side only: nothing
// in this app ever queries auth.users directly from a browser client.
export type StaffListRow = {
  user_id: string;
  display_name: string;
  email: string;
  role: StaffRole;
  created_at: string;
};

// ADMIN-1C Part B: the closed vocabulary migration 042's
// list_admin_audit_events() RPC validates its p_action/p_target_type
// filters against (supabase/migrations/042_admin_audit_visibility.sql).
// Deliberately separate from AuditEventRow.action/target_type below,
// which stay plain `string`: a row already IN the table is a fact that
// happened, and must render even if a future migration's vocabulary has
// moved on since -- these two types exist for the places that need to
// validate or label a KNOWN value (filter UI, ACTION_LABELS), not for
// narrowing what a raw DB row is allowed to contain.
// ADMIN-1C Part B PRE-FINALIZE CORRECTION: 'refund.review_rejected', not
// the first draft's 'refund.review_denied' -- matches
// refund_requests.status's own actual value ('rejected', migration 029's
// CHECK constraint) exactly, the same discipline report.dismissed
// already follows (book_reports.status's own 'dismissed' value, not a
// softer synonym).
export type AuditAction =
  | "staff.added"
  | "staff.role_changed"
  | "staff.removed"
  | "report.resolved"
  | "report.dismissed"
  | "refund.review_approved"
  | "refund.review_rejected"
  | "refund.issuance_submitted"
  // PEN-NAMES-1 (8a): staff removed a pen name's links.
  | "pen_name.links_removed"
  // ADMIN-2-TAKEDOWN: staff unpublished (took down) a book, or allowed
  // its author to publish it again.
  | "book.unpublished"
  | "book.allowed_again"
  // ADMIN-3-REVIEW: staff approved a book waiting for review (it went
  // live), or sent it back to its author.
  | "book.review_approved"
  | "book.review_sent_back";

export type AuditTargetType = "staff_members" | "book_reports" | "refund_requests" | "pen_names" | "books";

// Mirrors list_admin_audit_events()'s exact return shape. actor_id/
// actor_display_name are both nullable -- admin_audit_log.actor_id is
// ON DELETE SET NULL (migration 041), and the RPC's own LEFT JOIN to
// profiles means a still-present actor_id whose profile row is gone
// resolves actor_display_name to null rather than dropping the row.
// metadata is intentionally untyped beyond Record<string, unknown> --
// its shape varies per action and is never rendered raw (see
// formatAuditDetails in audit-log-logic.ts), so there is no value in a
// discriminated-union metadata type here.
export type AuditEventRow = {
  id: string;
  actor_id: string | null;
  actor_display_name: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

// ADMIN-1D Part B: the closed vocabulary
// refund_reconciliation_rows()/list_refund_reconciliation_states()
// (supabase/migrations/043_finance_reconciliation_reads.sql) computes
// and validates its p_operational_state filter against. Deliberately
// NOT the same set as RefundRequestStatus above -- this is a derived
// operational classification (refund_requests.status combined with the
// LATEST refund_issuance_attempts row for that request), not a raw
// column value. Critically, 'approved_attempt_stale_initiated' and
// 'approved_attempt_unknown' are both DISTINCT from "Stripe was never
// called" -- the refund-issuance durability ordering (a durable
// 'initiated' row commits BEFORE stripe.refunds.create() ever runs)
// means a stale 'initiated' row can equally mean the call never started,
// is still running past all plausible bounds, or even succeeded on
// Stripe's side before the local completion write landed. Nothing in
// this codebase may ever treat 'approved_attempt_stale_initiated' as
// "safe, nothing happened yet" -- see that migration's own Part 2
// comment for the full reasoning.
export type RefundOperationalState =
  | "requested"
  | "rejected"
  | "refunded"
  | "cancelled"
  | "approved_unattempted"
  | "approved_attempt_initiated"
  | "approved_attempt_stale_initiated"
  | "approved_attempt_unknown"
  | "approved_attempt_failed"
  | "approved_attempt_submitted";

// ALL-TXN-CURRENCY-4: the currency_state values every provenance-bearing
// RPC returns. 'free' only ever appears for a purchases row.
export type TransactionCurrencyState = "resolved" | "unknown" | "conflict" | "free";

// Mirrors list_refund_reconciliation_states()'s exact return shape.
// reader_id/reader_display_name and latest_attempt_* are all nullable --
// reader_id is ON DELETE SET NULL (migration 038), and a request with
// operational_state 'requested'/'rejected'/'cancelled', or 'approved_
// unattempted', legitimately has no refund_issuance_attempts row at all
// yet. stripe_refund_id/stripe_status are populated only once the
// latest attempt has actually reached Stripe (status 'submitted') --
// null for every earlier state, never fabricated.
export type FinanceRefundReconciliationRow = {
  refund_request_id: string;
  reader_id: string | null;
  reader_display_name: string | null;
  amount_cents: number;
  refund_request_status: RefundRequestStatus;
  requested_at: string;
  reviewed_at: string | null;
  latest_attempt_id: string | null;
  latest_attempt_status: string | null;
  latest_attempt_created_at: string | null;
  latest_attempt_updated_at: string | null;
  stripe_refund_id: string | null;
  stripe_status: string | null;
  operational_state: RefundOperationalState;
  needs_attention: boolean;
  // ALL-TXN-CURRENCY-4 (migration 20260923160231): the currency the
  // amount above is counted in, from transaction_currency_provenance().
  // currency is non-null exactly when currency_state is 'resolved';
  // 'unknown'/'conflict' rows must be displayed as unavailable, never
  // under a guessed currency.
  currency_state: TransactionCurrencyState;
  currency: string | null;
};

// Mirrors list_finance_disputes()'s exact return shape.
// transfer_reversal_failure_message is DELIBERATELY never part of this
// type -- that column can hold a raw, unbounded Stripe SDK error string
// (written by the Stripe webhook, since removed with Stripe), and the
// RPC itself never returns it. transfer_reversal_failure_code IS
// included -- Stripe's own short, bounded error-code taxonomy, safe to
// surface. status/reason are
// plain strings, not narrowed unions -- payment_disputes.status carries
// no CHECK constraint (Stripe's own vocabulary is open-ended, migration
// 035), so a row already in the table must always render even if it
// carries a value this file's own "known terminal statuses" allow-list
// (used only for the needs_attention computation, entirely inside SQL)
// hasn't seen before.
export type FinanceDisputeRow = {
  id: string;
  stripe_dispute_id: string;
  stripe_payment_intent_id: string;
  reader_id: string | null;
  reader_display_name: string | null;
  status: string;
  reason: string;
  amount_cents: number;
  created_at: string;
  updated_at: string;
  transfer_reversal_status: string;
  stripe_transfer_reversal_id: string | null;
  transfer_reversal_attempt_count: number;
  transfer_reversal_attempted_at: string | null;
  transfer_reversal_succeeded_at: string | null;
  transfer_reversal_failure_code: string | null;
  needs_attention: boolean;
  // ALL-TXN-CURRENCY-4 (migration 20260923160231): the currency the
  // amount above is counted in, from transaction_currency_provenance().
  // currency is non-null exactly when currency_state is 'resolved';
  // 'unknown'/'conflict' rows must be displayed as unavailable, never
  // under a guessed currency.
  currency_state: TransactionCurrencyState;
  currency: string | null;
};

// Mirrors list_finance_checkout_exceptions()'s exact return shape --
// single-book checkout reconciliation only (book_checkout_intents). See
// that RPC's own migration comment for why no bundle equivalent exists:
// bundle_checkout_snapshots has no completed_at-equivalent column, so
// "Stripe confirmed payment but Librum failed to fulfill" cannot be
// safely distinguished from "the reader never paid" for a bundle
// checkout with the current schema. reconciliation_reason is always
// non-null for every row this RPC returns (the underlying CHECK
// constraint guarantees it whenever completed_at is set and fulfilled_at
// is null) -- typed as a plain string here anyway, matching
// AuditEventRow.action/target_type's own "a row already in the table is
// a fact that happened" precedent, so a future migration widening the
// reconciliation_reason vocabulary never requires a type change here.
export type FinanceCheckoutExceptionRow = {
  intent_id: string;
  book_id: string | null;
  book_title: string;
  reader_id: string | null;
  reader_display_name: string | null;
  price_cents_at_checkout: number;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  completed_at: string;
  reconciliation_reason: string;
  created_at: string;
  // ALL-TXN-CURRENCY-4: book_checkout_intents.currency, the intent's own
  // frozen currency -- always 'resolved'.
  currency_state: TransactionCurrencyState;
  currency: string | null;
};

// Mirrors list_finance_refund_entitlement_mismatches()'s exact return
// shape. Each of the three mismatch_type values is a SAFE-DIRECTION-ONLY
// signal (an EXISTS-based positive finding, never inferred from an
// absence of rows) -- see that RPC's own migration comment for exactly
// why the absence direction is unsafe (a repurchase of the same book
// silently overwrites that book's purchases row's own
// stripe_payment_intent_id, so "zero matching purchases rows" does not
// reliably mean anything by itself).
export type RefundEntitlementMismatchType =
  | "refunded_request_active_purchase"
  | "refunded_request_active_bundle_snapshot"
  | "purchase_refunded_request_unresolved";

export type FinanceRefundEntitlementMismatchRow = {
  mismatch_type: RefundEntitlementMismatchType;
  refund_request_id: string | null;
  purchase_id: string | null;
  bundle_checkout_snapshot_id: string | null;
  reader_id: string | null;
  reader_display_name: string | null;
  stripe_payment_intent_id: string;
  amount_cents: number;
  // ALL-TXN-CURRENCY-4 (migration 20260923160231): the currency the
  // amount above is counted in, from transaction_currency_provenance().
  // currency is non-null exactly when currency_state is 'resolved';
  // 'unknown'/'conflict' rows must be displayed as unavailable, never
  // under a guessed currency.
  currency_state: TransactionCurrencyState;
  currency: string | null;
};

// Mirrors get_finance_summary_counts()'s exact return shape -- counts
// only, deliberately no monetary aggregate (see that RPC's own migration
// comment: no SUM(amount_cents) anywhere, since none of these counts
// have a concrete operational use for a dollar total).
export type FinanceSummaryCounts = {
  refund_needs_attention_count: number;
  dispute_needs_attention_count: number;
  checkout_exception_count: number;
  refund_entitlement_mismatch_count: number;
};

// LEDGER-1D: mirrors get_author_financial_summary()'s exact return shape
// (migration 050) -- one row per currency the author has ever earned in,
// never a cross-currency total. Every *_minor field is an integer minor-
// unit amount (cents); paid_out_minor and lifetime_refund_minor are both
// reported as positive magnitudes even though the underlying ledger rows
// are negative, matching the RPC's own sign-flipping convention.
// available_minor/current_balance_minor may be legitimately NEGATIVE
// (e.g. a paid-out sale later refunded) and must never be clamped to
// zero for display. No payment/payout/refund/provider identifier, and no
// buyer identity, appears anywhere in this shape.
export type AuthorFinancialSummaryRow = {
  currency: string;
  lifetime_sale_minor: number;
  lifetime_refund_minor: number;
  lifetime_adjustment_minor: number;
  net_earnings_minor: number;
  paid_out_minor: number;
  pending_minor: number;
  available_minor: number;
  current_balance_minor: number;
};

// LEDGER-1D: mirrors list_author_financial_activity()'s exact return
// shape (migration 050) -- keyset-paginated, own-ledger-rows-only. Never
// carries payment_id, payout_id, payment_refund_id, reference_type,
// reference_id, or any provider/buyer identifier. book_id/book_title are
// null for entries with no purchase_id (payout, adjustment).
export type AuthorFinancialActivityRow = {
  id: string;
  entry_type: "sale" | "refund" | "payout" | "adjustment";
  amount_minor: number;
  currency: string;
  gross_amount_minor: number | null;
  librum_amount_minor: number | null;
  royalty_rate_bps: number | null;
  available_at: string | null;
  created_at: string;
  book_id: string | null;
  book_title: string | null;
};

// LEDGER-1E-C: mirrors get_author_payout_overview()'s exact return shape
// (migration 052, widened by migration 055/BANK-PAYOUT-1C Part 8) -- a
// reservation-aware payoutability snapshot layered on top of
// author_ledger_balance(), never a redefinition of it.
// available_for_payout_minor is deliberately NOT clamped to zero (a
// processing/reconciling reservation can outlive the ledger debit that
// funded it, e.g. a refund posted after the reservation was made) -- it
// must render as a real negative number, never floored. threshold_minor
// is null exactly when threshold_configured is false; never a fabricated
// default. No provider/reference/internal identifier, and no bank
// destination data (beneficiary/IBAN), appears anywhere in this shape --
// minimum_policy_configured/effective_threshold_minor/
// destination_configured are honestly null/false whenever no active
// platform minimum policy exists for that currency, exactly mirroring
// author_payout_eligibility()'s own fail-closed semantics.
export type AuthorPayoutOverviewRow = {
  currency: string;
  ledger_available_minor: number;
  reserved_minor: number;
  available_for_payout_minor: number;
  threshold_configured: boolean;
  threshold_minor: number | null;
  threshold_reached: boolean;
  minimum_policy_configured: boolean;
  effective_threshold_minor: number | null;
  destination_configured: boolean;
};

// LEDGER-1E-C: mirrors list_author_payout_history()'s exact return shape
// (migration 052) -- keyset-paginated, own-payout-rows-only. Never
// carries provider, provider_reference, failure_code, payout_run_id, or
// any other internal correlation identifier -- those remain
// finance.view/staff-only via the raw author_payouts table. `status`
// passes through verbatim (never collapsed/relabeled); the UI owns
// mapping each of the 6 values to safe, factual copy.
export type AuthorPayoutHistoryRow = {
  id: string;
  amount_minor: number;
  currency: string;
  status: "pending" | "processing" | "paid" | "failed" | "cancelled" | "reconciling";
  created_at: string;
  processing_at: string | null;
  paid_at: string | null;
  failed_at: string | null;
};
