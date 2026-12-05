-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for SF3N1
-- (supabase/migrations/20261205140000_staff_sale_refuses_librum_books.sql,
-- audit AUDIT-SMALL-FIXES-r1 N1; Renato 2026-12-05 "r44x c").
--
-- * part1 staff_set_book_sale keeps its shape and grant.
-- * part2 Owner and Admin get 'not_found' for a Librum book (live or
--   draft), before any sale rule, and nothing is written.
-- * part3 staff still set sales on authors' books (rules and audit row
--   as before), the Librum editor still sets a Librum book's sale, and
--   staff can still end it from Admin.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/132_staff_sale_refuses_librum_books.test.sql
--
-- Against the BASE schema (staging 7180d7b8) it fails at part2 (the
-- Owner's sale is saved): the negative control. Everything runs inside
-- one transaction and is rolled back.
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

-- Runs p_sql as p_role with auth.uid() = p_sub; returns its one value,
-- or 'SQLSTATE:message' when it raised.
create function pg_temp.value_as(p_role text, p_sub text, p_sql text) returns text
  language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_out text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_sub, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_out;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    v_out := v_state || ':' || v_msg;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v_out;
end;
$$;

-- Accounts: author A, the Librum account L, owner O, admin D, moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1320000-0000-4000-8000-00000000000a', 'p132-a@test', now(), '{"display_name":"P132 Author A"}'),
  ('e1320000-0000-4000-8000-0000000000b1', 'p132-l@test', now(), '{"display_name":"P132 L"}'),
  ('e1320000-0000-4000-8000-0000000000f0', 'p132-o@test', now(), '{"display_name":"P132 Owner"}'),
  ('e1320000-0000-4000-8000-0000000000f1', 'p132-d@test', now(), '{"display_name":"P132 Admin"}'),
  ('e1320000-0000-4000-8000-0000000000f3', 'p132-m@test', now(), '{"display_name":"P132 Mod"}');

update public.profiles set role = 'author', public_author_name = 'P132 Author A'
 where id = 'e1320000-0000-4000-8000-00000000000a';

insert into public.staff_members (user_id, role) values
  ('e1320000-0000-4000-8000-0000000000f0', 'owner'),
  ('e1320000-0000-4000-8000-0000000000f1', 'admin'),
  ('e1320000-0000-4000-8000-0000000000f3', 'moderator');

create function pg_temp.d(p_days integer) returns date
  language sql stable as $$ select (now() at time zone 'Europe/Tirane')::date + p_days $$;

create function pg_temp.svc(p_sql text) returns text
  language sql as $$ select pg_temp.value_as('service_role', null, p_sql) $$;

-- staff_set_book_sale as a staff member (authenticated, auth.uid() = p_sub).
create function pg_temp.staff_set(p_sub text, p_book text, p_price integer) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', p_sub,
    format($q$select public.staff_set_book_sale(%L, %s, pg_temp.d(1), pg_temp.d(5))$q$, p_book, p_price))
$$;

select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1320000-0000-4000-8000-0000000000b1', 'e1320000-0000-4000-8000-0000000000f0')$q$) = 'created',
  'setup: the Librum account is made');

-- Books: L1 Librum live paid, L2 Librum draft, A1 author's live paid
-- (all 60 days old, so a sale may start tomorrow).
insert into public.books (id, author_id, title, status, price_all, published_at) values
  ('e1321000-0000-4000-8000-0000000000b1', 'e1320000-0000-4000-8000-0000000000b1', 'P132 L1', 'published', 499, now() - interval '60 days'),
  ('e1321000-0000-4000-8000-0000000000a1', 'e1320000-0000-4000-8000-00000000000a', 'P132 A1', 'published', 499, now() - interval '60 days');
insert into public.books (id, author_id, title, status, price_all) values
  ('e1321000-0000-4000-8000-0000000000b2', 'e1320000-0000-4000-8000-0000000000b1', 'P132 L2', 'draft', 499);
update public.books set price_all_changed_at = now() - interval '60 days' where id::text like 'e1321000-%';

-- ============================================================
-- Part 1: shape and grants unchanged.
-- ============================================================
select pg_temp.assert(
  has_function_privilege('authenticated', 'public.staff_set_book_sale(uuid,integer,date,date)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.staff_set_book_sale(uuid,integer,date,date)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.staff_set_book_sale(uuid,integer,date,date)', 'EXECUTE')
  and not has_function_privilege('public', 'public.staff_set_book_sale(uuid,integer,date,date)', 'EXECUTE')
  and (select prosecdef and proconfig = array['search_path=""']
         from pg_catalog.pg_proc where oid = 'public.staff_set_book_sale(uuid,integer,date,date)'::regprocedure),
  'part1: staff_set_book_sale keeps definer, empty search_path, authenticated only');

-- ============================================================
-- Part 2: Owner and Admin can't set a sale on a Librum book.
-- ============================================================
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f0', 'e1321000-0000-4000-8000-0000000000b1', 299) = 'not_found',
  'part2: the Owner is refused on a live Librum book');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000b1', 299) = 'not_found',
  'part2: an Admin is refused on a live Librum book');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000b2', 299) = 'not_found',
  'part2: and on a Librum draft');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000b1', 600) = 'not_found',
  'part2: refused before any sale rule is checked');
select pg_temp.assert(
  not exists (select 1 from public.book_sales where book_id::text like 'e1321000-%-0000000000b_')
  and not exists (select 1 from public.admin_audit_log where action = 'book.sale_set' and target_id::text like 'e1321000-%'),
  'part2: nothing written: no sale, no audit row');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f3', 'e1321000-0000-4000-8000-0000000000b1', 299) like '%not authorized%',
  'part2: a moderator is still refused as before');
select pg_temp.assert(
  pg_temp.staff_set('', 'e1321000-0000-4000-8000-0000000000b1', 299) like '%not authenticated%',
  'part2: no login is still refused as before');

-- ============================================================
-- Part 3: everything else as before.
-- ============================================================
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000a1', 299) = 'ok',
  'part3: staff still set a sale on an author''s book');
select pg_temp.assert(
  (select set_by = 'staff' and set_by_user = 'e1320000-0000-4000-8000-0000000000f1' and sale_price_all = 299
     from public.book_sales where book_id = 'e1321000-0000-4000-8000-0000000000a1' and ended_at is null)
  and exists (select 1 from public.admin_audit_log where action = 'book.sale_set'
                 and target_id = 'e1321000-0000-4000-8000-0000000000a1'
                 and actor_id = 'e1320000-0000-4000-8000-0000000000f1'),
  'part3: as a staff sale, with its audit row');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000a1', 600) = 'price_not_below',
  'part3: the sale rules still apply to an author''s book');
select pg_temp.assert(
  pg_temp.staff_set('e1320000-0000-4000-8000-0000000000f1', 'e1321000-0000-4000-8000-0000000000ff', 299) = 'not_found',
  'part3: a missing book is still not_found');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_set_book_sale('e1321000-0000-4000-8000-0000000000b1', 299, pg_temp.d(1),
                 pg_temp.d(5), 'e1320000-0000-4000-8000-0000000000f1')$q$) = 'ok',
  'part3: the Librum editor still sets a Librum book''s sale');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1320000-0000-4000-8000-0000000000f0',
    $q$select public.staff_end_book_sale('e1321000-0000-4000-8000-0000000000b1')$q$) = 'ok',
  'part3: staff can still end a Librum book''s sale from Admin');
select pg_temp.assert(
  (select ended_by = 'staff' and ended_at is not null from public.book_sales
    where book_id = 'e1321000-0000-4000-8000-0000000000b1'),
  'part3: ended as staff, as before');

select pg_temp.assert((select n >= 15 from pg_temp.assertions_run), 'all assertions ran');

do $$ begin raise notice 'PASS: % assertions', (select n from pg_temp.assertions_run); end $$;

rollback;
