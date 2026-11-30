-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for the review emails
-- (supabase/migrations/20261130210000_review_emails.sql, idea 34 + X3,
-- Renato 2026-11-30 rq1-rq8).
--
-- * part1 shapes and grants: the three tables and three functions are
--   closed to anon and authenticated; service_role gets only what the
--   job and the off page use.
-- * part2 review_email_off_token: one stable token per account, none
--   for an unknown account.
-- * part3 claim_review_request_emails: finished-in-reader or 14 days
--   (rq1 a), bought and free (rq2 a), only purchases after the start
--   (rq4 a); never the book's author, a refunded purchase, an unpublished
--   book, a reader who reviewed (any status), turned the emails off, is
--   suspended or is being deleted; at most once per reader and book;
--   the limit is honoured and checked.
-- * part4 claim_review_author_email: once per approved review (rq5 a),
--   never for a pending review; send = false when the author turned the
--   emails off (still marked).
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/127_review_emails.test.sql
--
-- Against the BASE schema (staging 6b76bf0) it fails at part1 (no
-- email_preferences table): the negative control. Everything runs
-- inside one transaction and is rolled back.
begin;

set local client_min_messages = warning;

create table pg_temp.assertions_run (n integer not null);
insert into pg_temp.assertions_run values (0);

create function pg_temp.assert(condition boolean, message text) returns void
  language plpgsql as $$
begin
  update pg_temp.assertions_run set n = n + 1;
  if not condition or condition is null then
    raise exception 'FAIL: %', message;
  end if;
end;
$$;

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_fn text;
  v_tab text;
begin
  foreach v_tab in array array['public.email_preferences', 'public.review_emails_start', 'public.review_request_emails'] loop
    perform pg_temp.assert(
      (select relrowsecurity from pg_catalog.pg_class where oid = v_tab::regclass),
      format('part1: %s has row level security on', v_tab));
    perform pg_temp.assert(
      not has_table_privilege('anon', v_tab, 'SELECT, INSERT, UPDATE, DELETE')
      and not has_table_privilege('authenticated', v_tab, 'SELECT, INSERT, UPDATE, DELETE'),
      format('part1: anon and authenticated have nothing on %s', v_tab));
  end loop;

  perform pg_temp.assert(has_table_privilege('service_role', 'public.email_preferences', 'SELECT')
    and not has_table_privilege('service_role', 'public.email_preferences', 'INSERT, DELETE')
    and has_column_privilege('service_role', 'public.email_preferences', 'reader_review_emails_off_at', 'UPDATE')
    and has_column_privilege('service_role', 'public.email_preferences', 'author_review_emails_off_at', 'UPDATE')
    and not has_column_privilege('service_role', 'public.email_preferences', 'off_token', 'UPDATE')
    and not has_column_privilege('service_role', 'public.email_preferences', 'user_id', 'UPDATE'),
    'part1: service_role reads email_preferences and updates only the two switches');
  perform pg_temp.assert(not has_table_privilege('service_role', 'public.review_emails_start', 'SELECT, INSERT, UPDATE, DELETE'),
    'part1: service_role has nothing on review_emails_start');
  perform pg_temp.assert(has_table_privilege('service_role', 'public.review_request_emails', 'SELECT, DELETE')
    and not has_table_privilege('service_role', 'public.review_request_emails', 'INSERT, UPDATE'),
    'part1: service_role reads and deletes review_request_emails only');
  perform pg_temp.assert((select count(*) from public.review_emails_start) = 1,
    'part1: review_emails_start has its one row');
  perform pg_temp.assert(
    (select data_type || '|' || is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'reviews' and column_name = 'author_notified_at') = 'timestamp with time zone|YES',
    'part1: reviews.author_notified_at is a nullable timestamptz');

  foreach v_fn in array array[
    'public.review_email_off_token(uuid)',
    'public.claim_review_request_emails(integer)',
    'public.claim_review_author_email(uuid)'] loop
    perform pg_temp.assert(
      (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s is security definer with an empty search_path', v_fn));
    perform pg_temp.assert(
      not has_function_privilege('public', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and has_function_privilege('service_role', v_fn, 'EXECUTE'),
      format('part1: only service_role may call %s', v_fn));
  end loop;
end $$;

-- Accounts: author A (pen name), readers R1..R9, moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1270000-0000-4000-8000-00000000000a', 'p127-a@test', now(), '{"role":"author","display_name":"P127 Author"}'),
  ('e1270000-0000-4000-8000-0000000000f3', 'p127-m@test', now(), '{"role":"reader","display_name":"P127 M"}');
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('e1270000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, format('p127-r%s@test', i), now(),
       '{"role":"reader","display_name":"P127 R"}'
  from generate_series(1, 9) i;

insert into public.staff_members (user_id, role) values
  ('e1270000-0000-4000-8000-0000000000f3', 'moderator');

insert into public.books (id, author_id, title, status, price_all, published_at, pen_name_id) values
  ('e1270001-0000-4000-8000-0000000000b1', 'e1270000-0000-4000-8000-00000000000a', 'P127 Paid', 'published', 199, now() - interval '60 days', null),
  ('e1270001-0000-4000-8000-0000000000b2', 'e1270000-0000-4000-8000-00000000000a', 'P127 Free', 'published', 0, now() - interval '60 days', null),
  ('e1270001-0000-4000-8000-0000000000b3', 'e1270000-0000-4000-8000-00000000000a', 'P127 Draft', 'draft', 199, null, null);

-- The start is 30 days ago, so purchases can be older than 14 days.
update public.review_emails_start set started_at = now() - interval '30 days';

-- r(n) = reader n's id.
create function pg_temp.r(n integer) returns uuid
  language sql immutable as $$ select ('e1270000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;

insert into public.purchases (book_id, reader_id, stripe_checkout_session_id, amount_cents, refunded_at, created_at) values
  -- R1: paid, 20 days ago -> due (14 days).
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(1), 'cs_p127_1', 19900, null, now() - interval '20 days'),
  -- R2: free, 20 days ago -> due (rq2 a: free too).
  ('e1270001-0000-4000-8000-0000000000b2', pg_temp.r(2), 'cs_p127_2', 0, null, now() - interval '20 days'),
  -- R3: 2 days ago, finished in the reader -> due.
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(3), 'cs_p127_3', 19900, null, now() - interval '2 days'),
  -- R4: 2 days ago, half read -> not due yet.
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(4), 'cs_p127_4', 19900, null, now() - interval '2 days'),
  -- R5: before the start (40 days ago) -> never (rq4 a).
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(5), 'cs_p127_5', 19900, null, now() - interval '40 days'),
  -- R6: refunded -> never.
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(6), 'cs_p127_6', 19900, now() - interval '1 day', now() - interval '20 days'),
  -- R7: already reviewed (pending) -> never.
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(7), 'cs_p127_7', 19900, null, now() - interval '20 days'),
  -- R8: turned the emails off -> never.
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(8), 'cs_p127_8', 19900, null, now() - interval '20 days'),
  -- R9: unpublished book -> never; and asks for deletion on the paid book.
  ('e1270001-0000-4000-8000-0000000000b3', pg_temp.r(9), 'cs_p127_9', 19900, null, now() - interval '20 days'),
  ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(9), 'cs_p127_9b', 19900, null, now() - interval '20 days'),
  -- The author owns their own free book -> never.
  ('e1270001-0000-4000-8000-0000000000b2', 'e1270000-0000-4000-8000-00000000000a', 'cs_p127_a', 0, null, now() - interval '20 days');

insert into public.reading_places (user_id, book_id, char_offset, progress) values
  (pg_temp.r(3), 'e1270001-0000-4000-8000-0000000000b1', 1000, 0.999),
  (pg_temp.r(4), 'e1270001-0000-4000-8000-0000000000b1', 500, 0.5);

insert into public.reviews (book_id, reader_id, rating, body, status, updated_at)
values ('e1270001-0000-4000-8000-0000000000b1', pg_temp.r(7), 4, 'P127 pending', 'pending', now());

insert into public.account_deletion_requests (user_id, delete_after)
values (pg_temp.r(9), now() + interval '30 days');

-- ============================================================
-- Part 2: the off token.
-- ============================================================
do $$
declare
  v_one uuid;
  v_two uuid;
begin
  set local role service_role;
  v_one := public.review_email_off_token(pg_temp.r(8));
  v_two := public.review_email_off_token(pg_temp.r(8));
  reset role;
  perform pg_temp.assert(v_one is not null and v_one = v_two, 'part2: one stable token per account');
  perform pg_temp.assert(public.review_email_off_token('e1279999-0000-4000-8000-000000000000') is null,
    'part2: no token (and no row) for an unknown account');
  perform pg_temp.assert(public.review_email_off_token(null) is null, 'part2: no token for null');
  perform pg_temp.assert((select count(*) from public.email_preferences where user_id = pg_temp.r(8)) = 1,
    'part2: exactly one row for the account');
end $$;

-- R8 turns the reader emails off through the page's column.
set local role service_role;
update public.email_preferences set reader_review_emails_off_at = now() where user_id = pg_temp.r(8);
reset role;

-- ============================================================
-- Part 3: the readers to ask.
-- ============================================================
do $$
declare
  v_got text;
  v_n integer;
begin
  begin
    perform public.claim_review_request_emails(0);
    perform pg_temp.assert(false, 'part3: limit 0 must be refused');
  exception when raise_exception then
    perform pg_temp.assert(true, 'part3: limit 0 refused');
  end;
  begin
    perform public.claim_review_request_emails(201);
    perform pg_temp.assert(false, 'part3: limit 201 must be refused');
  exception when raise_exception then
    perform pg_temp.assert(true, 'part3: limit 201 refused');
  end;

  -- Limit 1 takes the oldest due purchase only.
  set local role service_role;
  select count(*) into v_n from public.claim_review_request_emails(1);
  reset role;
  perform pg_temp.assert(v_n = 1, 'part3: the limit is honoured');

  set local role service_role;
  select string_agg(title || '|' || coalesce(off_token::text <> '', false)::text, ';' order by title)
    into v_got from public.claim_review_request_emails(50);
  reset role;
  perform pg_temp.assert(
    (select string_agg(b.title || ':' || q.user_id::text, ';' order by q.user_id)
       from public.review_request_emails q join public.books b on b.id = q.book_id)
    = 'P127 Paid:' || pg_temp.r(1) || ';P127 Free:' || pg_temp.r(2) || ';P127 Paid:' || pg_temp.r(3),
    'part3: R1 (14 days), R2 (free) and R3 (finished) are asked, nobody else');
  perform pg_temp.assert(v_got is not null and v_got not like '%false%',
    'part3: each returned row carries a token');

  set local role service_role;
  select count(*) into v_n from public.claim_review_request_emails(50);
  reset role;
  perform pg_temp.assert(v_n = 0, 'part3: a second run asks nobody again');

  -- R4 finishes the book -> asked next run.
  update public.reading_places set progress = 1 where user_id = pg_temp.r(4);
  set local role service_role;
  select string_agg(user_id::text, ';') into v_got from public.claim_review_request_emails(50);
  reset role;
  perform pg_temp.assert(v_got = pg_temp.r(4)::text, 'part3: R4 is asked once finished');

  -- A row taken back (Resend refused) is asked again.
  set local role service_role;
  delete from public.review_request_emails where user_id = pg_temp.r(4);
  select string_agg(user_id::text, ';') into v_got from public.claim_review_request_emails(50);
  reset role;
  perform pg_temp.assert(v_got = pg_temp.r(4)::text, 'part3: a taken-back row is asked again');

  -- Suspension holds a due reader back.
  update public.purchases set created_at = now() - interval '20 days' where reader_id = pg_temp.r(4);
  delete from public.review_request_emails where user_id = pg_temp.r(4);
  insert into public.account_suspensions (user_id, reason) values (pg_temp.r(4), 'P127 test');
  set local role service_role;
  select count(*) into v_n from public.claim_review_request_emails(50);
  reset role;
  perform pg_temp.assert(v_n = 0, 'part3: a suspended reader is not asked');
end $$;

-- ============================================================
-- Part 4: the author email.
-- ============================================================
do $$
declare
  v_review uuid;
  v_row record;
  v_n integer;
begin
  -- R1 reviews; while pending nothing is returned.
  insert into public.reviews (id, book_id, reader_id, rating, body, title, status, updated_at)
  values ('e1270002-0000-4000-8000-000000000001', 'e1270001-0000-4000-8000-0000000000b1', pg_temp.r(1), 5,
          'P127 body', 'P127 title', 'pending', now());
  v_review := 'e1270002-0000-4000-8000-000000000001';

  set local role service_role;
  select count(*) into v_n from public.claim_review_author_email(v_review);
  reset role;
  perform pg_temp.assert(v_n = 0, 'part4: nothing for a pending review');

  update public.reviews set status = 'approved' where id = v_review;
  set local role service_role;
  select * into v_row from public.claim_review_author_email(v_review);
  reset role;
  perform pg_temp.assert(v_row.author_id = 'e1270000-0000-4000-8000-00000000000a'
    and v_row.book_title = 'P127 Paid' and v_row.rating = 5
    and v_row.review_title = 'P127 title' and v_row.review_body = 'P127 body'
    and v_row.off_token is not null and v_row.send,
    'part4: the approved review is returned once, with send = true');

  set local role service_role;
  select count(*) into v_n from public.claim_review_author_email(v_review);
  reset role;
  perform pg_temp.assert(v_n = 0, 'part4: never twice for the same review');

  -- The author turns the emails off: the next review is marked, send = false.
  update public.email_preferences set author_review_emails_off_at = now()
   where user_id = 'e1270000-0000-4000-8000-00000000000a';
  insert into public.reviews (id, book_id, reader_id, rating, body, status, updated_at)
  values ('e1270002-0000-4000-8000-000000000002', 'e1270001-0000-4000-8000-0000000000b2', pg_temp.r(2), 2,
          '', 'approved', now());
  set local role service_role;
  select * into v_row from public.claim_review_author_email('e1270002-0000-4000-8000-000000000002');
  reset role;
  perform pg_temp.assert(v_row.send = false, 'part4: send = false when the author turned them off');
  perform pg_temp.assert(
    (select author_notified_at is not null from public.reviews where id = 'e1270002-0000-4000-8000-000000000002'),
    'part4: still marked, so turning them back on never sends it');

  perform pg_temp.assert(
    (select author_notified_at is null from public.reviews where reader_id = pg_temp.r(7)),
    'part4: a pending review stays unmarked');
end $$;

select pg_temp.assert((select n from pg_temp.assertions_run) = 36, 'all 36 assertions ran');

rollback;
