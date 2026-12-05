-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for Supabase's 2026-10-30 Data API
-- change: new tables and views in public no longer get SELECT, INSERT,
-- UPDATE or DELETE for anon, authenticated and service_role by default
-- (00_stub_supabase_platform.sql models the new default; schema.sql's
-- last section grants explicitly what the old default used to give).
--
-- * Snapshot: every table/view/sequence privilege and every column
--   privilege that anon, authenticated and service_role hold in public
--   (MAINTAIN excluded) must equal the 367 rows below EXACTLY, both ways.
--   The rows are staging's real grants, read on 2026-10-22, which equal
--   the old-default rebuild of schema.sql, plus PEOPLE-1's three
--   account_suspensions rows (migration 20261023090000) and DOWNLOADS-1's
--   three book_downloads rows (migration 20261024090000), and with
--   SECURITY-9B's narrowed anon/authenticated rows for book_reports,
--   book_views, bundle_checkout_reader_holds, bundle_checkout_reservations
--   and wishlist_items (migration 20261024200000), plus HOME-PICKS-1's
--   three home_featured_slots and three public_home_featured_slots rows
--   (migration 20261025100000), plus DISCOUNT-LIMIT-1's INSERT on
--   discount_codes.max_uses (migration 20261027120000), and with BD13's
--   reviews narrowed to SELECT for authenticated (its INSERT and four
--   column UPDATE rows removed; migration 20261102120000), plus BD15 P1's
--   three pd_works and three book_ai_disclosures rows (migration
--   20261103200000), plus BD15 P5b-1's three book_pending_changes rows
--   (migration 20261104170000), plus BD15 P5b-3b's three
--   book_pending_changes_version_seq rows, no privilege for any role
--   (migration 20261105120000), plus BD16 P1's three
--   preorder_notify_requests rows (migration 20261106120000), plus Upload
--   notes D's three book_file_words rows (migration 20261107140000), plus K8+K10's
--   nine reading_places, reader_bookmarks and reader_highlights rows and nine
--   column UPDATE rows (migration 20261115160000), plus the feedback button's
--   three reader_feedback rows, no privilege for any role (migration
--   20261115200000), plus K6's three classic_authors and three
--   public_classic_authors rows (migration 20261116180000), plus the blog's
--   four is_editorial and keywords column SELECT rows (migration
--   20261117230000), plus DEL's three account_deletion_requests and three
--   account_deletion_feedback rows (migration 20261118170000), plus patch B's
--   three blog_categories rows (migration 20261119180000), plus N18's three
--   error_email_throttle rows, no privilege for any role (migration
--   20261121170000), plus BR1's three blog_post_reactions rows (migration
--   20261123190000; authenticated SELECT only), plus build 3's three
--   author_tax_details rows (migration 20261123200000; authenticated
--   SELECT only), plus G4's three preorder_failure_alert_state rows, no
--   privilege for any role (migration 20261124180000), plus LBN's three
--   lbn_issued rows, no privilege for any role (migration
--   20261124190000), plus FV1's three book_file_versions rows
--   (migration 20261125120000; service_role SELECT only), plus the cart's
--   three cart_items rows (authenticated DELETE and SELECT; nothing for
--   anon or service_role) and four column rows (authenticated INSERT of
--   book_id, reader_id, gift_email, gift_note, and UPDATE of the two gift
--   columns) (migration 20261125130000), plus the gifts' three rows, no
--   table-wide privilege for any role, and ten column rows
--   (authenticated SELECT of every column but token_hash, claimed_by and
--   purchase_id) (migration 20261125140000), plus LR1 patch 2's three
--   libraria_category_buttons rows (SELECT for every role; migration
--   20261125150000), plus LR1 patch 3's three libraria_banner_slides
--   rows (authenticated and service_role SELECT; nothing for anon) and
--   three public_libraria_banner_slides rows (SELECT for every role;
--   migration 20261125200000), plus LR1 patch 4's three
--   libraria_reading_picks rows (authenticated and service_role SELECT;
--   nothing for anon) and three public_libraria_reading_picks rows
--   (SELECT for every role; migration 20261126090000), plus P7's three
--   book_sales rows (service_role SELECT only; migration
--   20261128200000), plus REVIEW-EMAILS' nine rows for email_preferences,
--   review_emails_start and review_request_emails and two column UPDATE
--   rows on email_preferences (service_role only; migration
--   20261130210000), plus PUB build 2's twelve rows for librum_authors,
--   librum_author_names, librum_author_shares and librum_author_links
--   (service_role SELECT only; migration 20261205100000), plus the PUB
--   build 2 fixes' three rows for librum_author_sale_credits (service_role
--   SELECT only; migration 20261205120000). A relation with no
--   privilege for a role is a row with '-'.
-- * Guard: anon holds no privilege at all (MAINTAIN included), checked
--   as its effective privilege (PUBLIC and role membership count), on
--   pen_names, books, profiles, purchases or payments.
-- * No table, view or column in public is granted to PUBLIC.
--
-- A new table or view needs explicit revoke + grant lines in its
-- migration and in schema.sql (revoke all on <rel> from public, anon,
-- authenticated, service_role; then the grants it needs). Update this
-- snapshot only on purpose, in the same change.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance (17 or newer: schema.sql uses the MAINTAIN privilege):
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/078_data_api_grant_contract.test.sql
--
-- Against the schema.sql without its 2026-10-30 grant section it fails
-- (service_role and others lose their grants): the negative control.
--
-- Everything runs inside one transaction and is rolled back at the end.

begin;

create temp table grant_contract_expected (kind text not null, line text not null) on commit drop;

insert into grant_contract_expected (kind, line) values
('col','cart_items.book_id | authenticated | INSERT'),
('col','cart_items.gift_email | authenticated | INSERT,UPDATE'),
('col','cart_items.gift_note | authenticated | INSERT,UPDATE'),
('col','cart_items.reader_id | authenticated | INSERT'),
('col','email_preferences.author_review_emails_off_at | service_role | UPDATE'),
('col','email_preferences.reader_review_emails_off_at | service_role | UPDATE'),
('col','gifts.book_id | authenticated | SELECT'),
('col','gifts.buyer_id | authenticated | SELECT'),
('col','gifts.claimed_at | authenticated | SELECT'),
('col','gifts.created_at | authenticated | SELECT'),
('col','gifts.id | authenticated | SELECT'),
('col','gifts.last_sent_at | authenticated | SELECT'),
('col','gifts.note | authenticated | SELECT'),
('col','gifts.recipient_email | authenticated | SELECT'),
('col','gifts.send_count | authenticated | SELECT'),
('col','gifts.status | authenticated | SELECT'),
('col','blog_posts.author_name | anon | SELECT'),
('col','blog_posts.author_name | authenticated | SELECT'),
('col','blog_posts.category | anon | SELECT'),
('col','blog_posts.category | authenticated | SELECT'),
('col','blog_posts.content_markdown | anon | SELECT'),
('col','blog_posts.content_markdown | authenticated | SELECT'),
('col','blog_posts.cover_image_path | anon | SELECT'),
('col','blog_posts.cover_image_path | authenticated | SELECT'),
('col','blog_posts.created_at | anon | SELECT'),
('col','blog_posts.created_at | authenticated | SELECT'),
('col','blog_posts.excerpt | anon | SELECT'),
('col','blog_posts.excerpt | authenticated | SELECT'),
('col','blog_posts.featured | anon | SELECT'),
('col','blog_posts.featured | authenticated | SELECT'),
('col','blog_posts.id | anon | SELECT'),
('col','blog_posts.id | authenticated | SELECT'),
('col','blog_posts.is_editorial | anon | SELECT'),
('col','blog_posts.is_editorial | authenticated | SELECT'),
('col','blog_posts.keywords | anon | SELECT'),
('col','blog_posts.keywords | authenticated | SELECT'),
('col','blog_posts.published_at | anon | SELECT'),
('col','blog_posts.published_at | authenticated | SELECT'),
('col','blog_posts.seo_description | anon | SELECT'),
('col','blog_posts.seo_description | authenticated | SELECT'),
('col','blog_posts.seo_title | anon | SELECT'),
('col','blog_posts.seo_title | authenticated | SELECT'),
('col','blog_posts.slug | anon | SELECT'),
('col','blog_posts.slug | authenticated | SELECT'),
('col','blog_posts.status | anon | SELECT'),
('col','blog_posts.status | authenticated | SELECT'),
('col','blog_posts.title | anon | SELECT'),
('col','blog_posts.title | authenticated | SELECT'),
('col','blog_posts.updated_at | anon | SELECT'),
('col','blog_posts.updated_at | authenticated | SELECT'),
('col','book_reviews.author_id | authenticated | SELECT'),
('col','book_reviews.book_id | authenticated | SELECT'),
('col','book_reviews.book_title | authenticated | SELECT'),
('col','book_reviews.decided_at | authenticated | SELECT'),
('col','book_reviews.message_to_author | authenticated | SELECT'),
('col','book_reviews.reason | authenticated | SELECT'),
('col','book_reviews.status | authenticated | SELECT'),
('col','book_reviews.submitted_at | authenticated | SELECT'),
('col','book_takedowns.author_id | authenticated | SELECT'),
('col','book_takedowns.book_id | authenticated | SELECT'),
('col','book_takedowns.book_title | authenticated | SELECT'),
('col','book_takedowns.bundle_ids | authenticated | SELECT'),
('col','book_takedowns.lifted_at | authenticated | SELECT'),
('col','book_takedowns.message_to_author | authenticated | SELECT'),
('col','book_takedowns.reason | authenticated | SELECT'),
('col','book_takedowns.taken_down_at | authenticated | SELECT'),
('col','books.series_id | authenticated | UPDATE'),
('col','books.series_position | authenticated | UPDATE'),
('col','discount_codes.active | authenticated | UPDATE'),
('col','discount_codes.amount_off_all | authenticated | INSERT'),
('col','discount_codes.author_id | authenticated | INSERT'),
('col','discount_codes.book_id | authenticated | INSERT'),
('col','discount_codes.code | authenticated | INSERT'),
('col','discount_codes.expires_at | authenticated | INSERT'),
('col','discount_codes.id | authenticated | INSERT'),
('col','discount_codes.max_uses | authenticated | INSERT'),
('col','discount_codes.percent_off | authenticated | INSERT'),
('col','pen_names.bio | authenticated | UPDATE'),
('col','pen_names.links | authenticated | UPDATE'),
('col','pen_names.name | authenticated | UPDATE'),
('col','profiles.display_name | authenticated | UPDATE'),
('col','profiles.public_author_name | authenticated | UPDATE'),
('col','reader_highlights.color | authenticated | UPDATE'),
('col','reader_highlights.end_offset | authenticated | UPDATE'),
('col','reader_highlights.note | authenticated | UPDATE'),
('col','reader_highlights.orphaned_at | authenticated | UPDATE'),
('col','reader_highlights.start_offset | authenticated | UPDATE'),
('col','reader_highlights.updated_at | authenticated | UPDATE'),
('col','reading_places.char_offset | authenticated | UPDATE'),
('col','reading_places.progress | authenticated | UPDATE'),
('col','reading_places.updated_at | authenticated | UPDATE'),
('col','series.author_id | authenticated | INSERT'),
('col','series.pen_name_id | authenticated | INSERT'),
('col','series.title | authenticated | INSERT'),
('rel','r account_deletion_feedback | anon | -'),
('rel','r account_deletion_feedback | authenticated | -'),
('rel','r account_deletion_feedback | service_role | SELECT'),
('rel','r account_deletion_requests | anon | -'),
('rel','r account_deletion_requests | authenticated | -'),
('rel','r account_deletion_requests | service_role | SELECT'),
('rel','r account_suspensions | anon | -'),
('rel','r account_suspensions | authenticated | -'),
('rel','r account_suspensions | service_role | SELECT'),
('rel','r admin_audit_log | anon | -'),
('rel','r admin_audit_log | authenticated | -'),
('rel','r admin_audit_log | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r author_ledger_entries | anon | -'),
('rel','r author_ledger_entries | authenticated | SELECT'),
('rel','r author_ledger_entries | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r author_payout_destinations | anon | -'),
('rel','r author_payout_destinations | authenticated | SELECT'),
('rel','r author_payout_destinations | service_role | -'),
('rel','r author_payout_settings | anon | -'),
('rel','r author_payout_settings | authenticated | SELECT'),
('rel','r author_payout_settings | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r author_tax_details | anon | -'),
('rel','r author_tax_details | authenticated | SELECT'),
('rel','r author_tax_details | service_role | -'),
('rel','r author_payouts | anon | -'),
('rel','r author_payouts | authenticated | SELECT'),
('rel','r author_payouts | service_role | SELECT'),
('rel','r blog_categories | anon | SELECT'),
('rel','r blog_categories | authenticated | SELECT'),
('rel','r blog_categories | service_role | -'),
('rel','r error_email_throttle | anon | -'),
('rel','r error_email_throttle | authenticated | -'),
('rel','r error_email_throttle | service_role | -'),
('rel','r preorder_failure_alert_state | anon | -'),
('rel','r preorder_failure_alert_state | authenticated | -'),
('rel','r preorder_failure_alert_state | service_role | -'),
('rel','r lbn_issued | anon | -'),
('rel','r lbn_issued | authenticated | -'),
('rel','r lbn_issued | service_role | -'),
('rel','r book_file_versions | anon | -'),
('rel','r book_file_versions | authenticated | -'),
('rel','r book_file_versions | service_role | SELECT'),
('rel','r book_sales | anon | -'),
('rel','r book_sales | authenticated | -'),
('rel','r book_sales | service_role | SELECT'),
('rel','r cart_items | anon | -'),
('rel','r cart_items | authenticated | DELETE,SELECT'),
('rel','r cart_items | service_role | -'),
('rel','r gifts | anon | -'),
('rel','r gifts | authenticated | -'),
('rel','r gifts | service_role | -'),
('rel','r libraria_category_buttons | anon | SELECT'),
('rel','r libraria_category_buttons | authenticated | SELECT'),
('rel','r libraria_category_buttons | service_role | SELECT'),
('rel','r libraria_banner_slides | anon | -'),
('rel','r libraria_banner_slides | authenticated | SELECT'),
('rel','r libraria_banner_slides | service_role | SELECT'),
('rel','r libraria_reading_picks | anon | -'),
('rel','r libraria_reading_picks | authenticated | SELECT'),
('rel','r libraria_reading_picks | service_role | SELECT'),
-- PUB build 1 part 1: the Librum account row, read by the service role
-- only; written only through create_librum_publisher_account.
('rel','r librum_publisher_account | anon | -'),
('rel','r librum_publisher_account | authenticated | -'),
('rel','r librum_publisher_account | service_role | SELECT'),
-- PUB build 2: authors under contract, their names, shares and sales
-- links; read by the service role only, written only through the
-- librum_author_* functions.
('rel','r librum_authors | anon | -'),
('rel','r librum_authors | authenticated | -'),
('rel','r librum_authors | service_role | SELECT'),
('rel','r librum_author_names | anon | -'),
('rel','r librum_author_names | authenticated | -'),
('rel','r librum_author_names | service_role | SELECT'),
('rel','r librum_author_shares | anon | -'),
('rel','r librum_author_shares | authenticated | -'),
('rel','r librum_author_shares | service_role | SELECT'),
('rel','r librum_author_links | anon | -'),
('rel','r librum_author_links | authenticated | -'),
('rel','r librum_author_links | service_role | SELECT'),
-- PUB build 2 fixes: each sale's author and share, stamped when sold.
('rel','r librum_author_sale_credits | anon | -'),
('rel','r librum_author_sale_credits | authenticated | -'),
('rel','r librum_author_sale_credits | service_role | SELECT'),
('rel','r blog_post_reactions | anon | -'),
('rel','r blog_post_reactions | authenticated | SELECT'),
('rel','r blog_post_reactions | service_role | -'),
('rel','r blog_posts | anon | -'),
('rel','r blog_posts | authenticated | -'),
('rel','r blog_posts | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r book_downloads | anon | -'),
('rel','r book_downloads | authenticated | -'),
('rel','r book_downloads | service_role | SELECT'),
('rel','r book_checkout_intents | anon | -'),
('rel','r book_checkout_intents | authenticated | -'),
('rel','r book_checkout_intents | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r book_contributors | anon | SELECT'),
('rel','r book_contributors | authenticated | DELETE,INSERT,SELECT'),
('rel','r book_contributors | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r book_reports | anon | -'),
('rel','r book_reports | authenticated | INSERT,SELECT'),
('rel','r book_reports | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r book_ai_disclosures | anon | -'),
('rel','r book_ai_disclosures | authenticated | -'),
('rel','r book_ai_disclosures | service_role | INSERT,SELECT,UPDATE'),
('rel','r book_file_words | anon | -'),
('rel','r book_file_words | authenticated | -'),
('rel','r book_file_words | service_role | INSERT,SELECT,UPDATE'),
('rel','r book_pending_changes | anon | -'),
('rel','r book_pending_changes | authenticated | -'),
('rel','r book_pending_changes | service_role | SELECT'),
('rel','S book_pending_changes_version_seq | anon | -'),
('rel','S book_pending_changes_version_seq | authenticated | -'),
('rel','S book_pending_changes_version_seq | service_role | -'),
('rel','r book_reviews | anon | -'),
('rel','r book_reviews | authenticated | -'),
('rel','r book_reviews | service_role | SELECT'),
('rel','r book_rights_declarations | anon | -'),
('rel','r book_rights_declarations | authenticated | SELECT'),
('rel','r book_rights_declarations | service_role | INSERT,SELECT'),
('rel','r book_takedowns | anon | -'),
('rel','r book_takedowns | authenticated | -'),
('rel','r book_takedowns | service_role | SELECT'),
('rel','r book_views | anon | -'),
('rel','r book_views | authenticated | SELECT'),
('rel','r book_views | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r books | anon | -'),
('rel','r books | authenticated | DELETE,SELECT'),
('rel','r books | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r bundle_books | anon | SELECT'),
('rel','r bundle_books | authenticated | SELECT'),
('rel','r bundle_books | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r bundle_checkout_reader_holds | anon | -'),
('rel','r bundle_checkout_reader_holds | authenticated | -'),
('rel','r bundle_checkout_reader_holds | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r bundle_checkout_reservations | anon | -'),
('rel','r bundle_checkout_reservations | authenticated | -'),
('rel','r bundle_checkout_reservations | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r bundle_checkout_snapshots | anon | -'),
('rel','r bundle_checkout_snapshots | authenticated | -'),
('rel','r bundle_checkout_snapshots | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r bundles | anon | -'),
('rel','r bundles | authenticated | DELETE,SELECT'),
('rel','r bundles | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r discount_codes | anon | -'),
('rel','r discount_codes | authenticated | DELETE,SELECT'),
('rel','r discount_codes | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r email_preferences | anon | -'),
('rel','r email_preferences | authenticated | -'),
('rel','r email_preferences | service_role | SELECT'),
('rel','r home_featured_slots | anon | -'),
('rel','r home_featured_slots | authenticated | -'),
('rel','r home_featured_slots | service_role | SELECT'),
('rel','r payment_disputes | anon | -'),
('rel','r payment_disputes | authenticated | -'),
('rel','r payment_disputes | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r payment_events | anon | -'),
('rel','r payment_events | authenticated | SELECT'),
('rel','r payment_events | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r payment_refunds | anon | -'),
('rel','r payment_refunds | authenticated | SELECT'),
('rel','r payment_refunds | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r payments | anon | -'),
('rel','r payments | authenticated | SELECT'),
('rel','r payments | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r payout_destination_snapshots | anon | -'),
('rel','r payout_destination_snapshots | authenticated | -'),
('rel','r payout_destination_snapshots | service_role | -'),
('rel','r payout_minimum_policy | anon | -'),
('rel','r payout_minimum_policy | authenticated | -'),
('rel','r payout_minimum_policy | service_role | -'),
('rel','r payout_reversal | anon | -'),
('rel','r payout_reversal | authenticated | -'),
('rel','r payout_reversal | service_role | -'),
('rel','r payout_runs | anon | -'),
('rel','r payout_runs | authenticated | -'),
('rel','r payout_runs | service_role | SELECT'),
('rel','r classic_authors | anon | -'),
('rel','r classic_authors | authenticated | -'),
('rel','r classic_authors | service_role | SELECT'),
('rel','r pd_works | anon | -'),
('rel','r pd_works | authenticated | -'),
('rel','r pd_works | service_role | DELETE,INSERT,SELECT,UPDATE'),
('rel','r pen_name_follows | anon | -'),
('rel','r pen_name_follows | authenticated | DELETE,INSERT,SELECT'),
('rel','r pen_name_follows | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r pen_names | anon | -'),
('rel','r pen_names | authenticated | SELECT'),
('rel','r pen_names | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r pok_book_checkout_orders | anon | -'),
('rel','r pok_book_checkout_orders | authenticated | -'),
('rel','r pok_book_checkout_orders | service_role | INSERT,SELECT,UPDATE'),
('rel','r preorder_notify_requests | anon | -'),
('rel','r preorder_notify_requests | authenticated | SELECT'),
('rel','r preorder_notify_requests | service_role | DELETE,SELECT,UPDATE'),
('rel','r profiles | anon | -'),
('rel','r profiles | authenticated | SELECT'),
('rel','r profiles | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r purchases | anon | -'),
('rel','r purchases | authenticated | SELECT'),
('rel','r purchases | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r reader_bookmarks | anon | -'),
('rel','r reader_bookmarks | authenticated | DELETE,INSERT,SELECT'),
('rel','r reader_bookmarks | service_role | -'),
('rel','r reader_feedback | anon | -'),
('rel','r reader_feedback | authenticated | -'),
('rel','r reader_feedback | service_role | -'),
('rel','r reader_highlights | anon | -'),
('rel','r reader_highlights | authenticated | DELETE,INSERT,SELECT'),
('rel','r reader_highlights | service_role | -'),
('rel','r reading_places | anon | -'),
('rel','r reading_places | authenticated | DELETE,INSERT,SELECT'),
('rel','r reading_places | service_role | -'),
('rel','r refund_issuance_attempts | anon | -'),
('rel','r refund_issuance_attempts | authenticated | -'),
('rel','r refund_issuance_attempts | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r refund_request_items | anon | -'),
('rel','r refund_request_items | authenticated | SELECT'),
('rel','r refund_request_items | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r refund_requests | anon | -'),
('rel','r refund_requests | authenticated | SELECT'),
('rel','r refund_requests | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r review_emails_start | anon | -'),
('rel','r review_emails_start | authenticated | -'),
('rel','r review_emails_start | service_role | -'),
('rel','r review_request_emails | anon | -'),
('rel','r review_request_emails | authenticated | -'),
('rel','r review_request_emails | service_role | DELETE,SELECT'),
('rel','r reviews | anon | -'),
('rel','r reviews | authenticated | SELECT'),
('rel','r reviews | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r series | anon | -'),
('rel','r series | authenticated | DELETE,SELECT'),
('rel','r series | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r staff_members | anon | -'),
('rel','r staff_members | authenticated | SELECT'),
('rel','r staff_members | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','r wishlist_items | anon | -'),
('rel','r wishlist_items | authenticated | DELETE,INSERT,SELECT'),
('rel','r wishlist_items | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v author_book_purchases | anon | -'),
('rel','v author_book_purchases | authenticated | SELECT'),
('rel','v author_book_purchases | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v author_bundle_sales | anon | -'),
('rel','v author_bundle_sales | authenticated | SELECT'),
('rel','v author_bundle_sales | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v public_classic_authors | anon | SELECT'),
('rel','v public_classic_authors | authenticated | SELECT'),
('rel','v public_classic_authors | service_role | SELECT'),
('rel','v public_libraria_banner_slides | anon | SELECT'),
('rel','v public_libraria_banner_slides | authenticated | SELECT'),
('rel','v public_libraria_banner_slides | service_role | SELECT'),
('rel','v public_libraria_reading_picks | anon | SELECT'),
('rel','v public_libraria_reading_picks | authenticated | SELECT'),
('rel','v public_libraria_reading_picks | service_role | SELECT'),
('rel','v public_books | anon | SELECT'),
('rel','v public_books | authenticated | SELECT'),
('rel','v public_books | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v public_bundles | anon | SELECT'),
('rel','v public_bundles | authenticated | SELECT'),
('rel','v public_bundles | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v public_home_featured_slots | anon | SELECT'),
('rel','v public_home_featured_slots | authenticated | SELECT'),
('rel','v public_home_featured_slots | service_role | SELECT'),
('rel','v public_pen_names | anon | SELECT'),
('rel','v public_pen_names | authenticated | SELECT'),
('rel','v public_pen_names | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v public_reviews | anon | SELECT'),
('rel','v public_reviews | authenticated | SELECT'),
('rel','v public_reviews | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v public_series | anon | SELECT'),
('rel','v public_series | authenticated | SELECT'),
('rel','v public_series | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v reader_bundle_purchases | anon | -'),
('rel','v reader_bundle_purchases | authenticated | SELECT'),
('rel','v reader_bundle_purchases | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'),
('rel','v reader_refund_requests | anon | -'),
('rel','v reader_refund_requests | authenticated | SELECT'),
('rel','v reader_refund_requests | service_role | DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE');

create temp table grant_contract_live on commit drop as
select 'rel'::text as kind,
       c.relkind::text || ' ' || c.relname || ' | ' || r.rolname || ' | ' ||
       coalesce((select string_agg(a.privilege_type, ',' order by a.privilege_type)
                 from aclexplode(c.relacl) a
                 where a.grantee = r.oid and a.privilege_type <> 'MAINTAIN'), '-') as line
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join (select oid, rolname from pg_roles
            where rolname in ('anon', 'authenticated', 'service_role')) r
where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S', 'p')
union all
select 'col', c.relname || '.' || att.attname || ' | ' || r.rolname || ' | ' ||
       string_agg(a.privilege_type, ',' order by a.privilege_type)
from pg_attribute att
join pg_class c on c.oid = att.attrelid
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(att.attacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public' and att.attacl is not null
  and r.rolname in ('anon', 'authenticated', 'service_role')
group by c.relname, att.attname, r.rolname;

-- part1: the snapshot, both directions.
do $$
declare
  v_expected int;
  v_diff text;
begin
  select count(*) into v_expected from grant_contract_expected;
  if v_expected <> 367 then
    raise exception 'FAIL: part1: the snapshot must hold 367 rows, holds %', v_expected;
  end if;

  select string_agg(side || ' ' || kind || ' ' || line, E'\n' order by side, kind, line)
    into v_diff
    from (select 'only_in_database:' as side, kind, line
            from (select kind, line from grant_contract_live
                  except
                  select kind, line from grant_contract_expected) a
          union all
          select 'only_in_snapshot:', kind, line
            from (select kind, line from grant_contract_expected
                  except
                  select kind, line from grant_contract_live) b) d;

  if v_diff is not null then
    raise exception E'FAIL: part1: Data API grants differ from the snapshot:\n%\n'
      'a new table/view needs explicit revoke + grant lines; update this snapshot only on purpose',
      v_diff;
  end if;
end $$;

-- part2: anon holds nothing on the private base tables. Checks the
-- EFFECTIVE privilege (has_table_privilege / has_any_column_privilege),
-- so a grant to PUBLIC or to a role anon is a member of counts too.
do $$
declare
  v_rel text;
  v_priv text;
  v_held text;
begin
  foreach v_rel in array array['pen_names', 'books', 'profiles', 'purchases', 'payments'] loop
    if to_regclass('public.' || v_rel) is null then
      raise exception 'FAIL: part2: public.% is missing', v_rel;
    end if;

    v_held := null;
    foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                  'REFERENCES', 'TRIGGER', 'MAINTAIN'] loop
      if has_table_privilege('anon', ('public.' || v_rel)::regclass, v_priv) then
        v_held := concat_ws(',', v_held, v_priv);
      end if;
    end loop;
    if v_held is not null then
      raise exception 'FAIL: part2: anon must hold no privilege on public.%, holds %', v_rel, v_held;
    end if;

    if has_any_column_privilege('anon', ('public.' || v_rel)::regclass, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FAIL: part2: anon must hold no column privilege on public.%', v_rel;
    end if;
  end loop;
end $$;

-- part3: nothing in public is granted to PUBLIC (every role, anon
-- included); part1 only reads the three named roles.
do $$
declare
  v_diff text;
begin
  select string_agg(line, E'\n' order by line)
    into v_diff
    from (select c.relkind::text || ' ' || c.relname || ' | PUBLIC | ' || a.privilege_type as line
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            cross join lateral aclexplode(c.relacl) a
           where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S', 'p')
             and a.grantee = 0
          union all
          select c.relname || '.' || att.attname || ' | PUBLIC | ' || a.privilege_type
            from pg_attribute att
            join pg_class c on c.oid = att.attrelid
            join pg_namespace n on n.oid = c.relnamespace
            cross join lateral aclexplode(att.attacl) a
           where n.nspname = 'public' and att.attacl is not null
             and a.grantee = 0) g;

  if v_diff is not null then
    raise exception E'FAIL: part3: tables, views and columns in public must not be granted to PUBLIC:\n%', v_diff;
  end if;
end $$;

rollback;
