-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for the review emails
-- (supabase/migrations/20261130210000_review_emails.sql). Drops the
-- three functions, the three tables and reviews.author_notified_at.
-- Data lost: the off switches people set, who was already asked about
-- which book, and which reviews their authors were told about. The app
-- change that goes with it (the daily job, the author email, the off
-- page) must be reverted first, or its calls fail.

begin;

drop function public.claim_review_author_email(uuid);
drop function public.claim_review_request_emails(integer);
drop function public.review_email_off_token(uuid);
drop table public.review_request_emails;
drop table public.review_emails_start;
drop table public.email_preferences;
alter table public.reviews drop column author_notified_at;

commit;
