-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for Amazon book page P7a, the sale
-- price (supabase/migrations/20261128200000_book_sale_prices.sql).
-- Renato's answers bp12 b, bp13 a, bp15 a, sp1 a-sp9 a (see the
-- migration header).
--
-- * part1 shapes and grants: books.price_all_changed_at (not null,
--   default now()); book_sales has RLS on and no privilege for anon or
--   authenticated; every new function is definer with an empty
--   search_path; the six callable ones are authenticated only; the
--   three internal ones are callable by nobody; public_books ends with
--   sale_price_all, sale_ends_on, sale_last_ended_at.
-- * part2 the author's rules (the price itself is written by the
--   trusted writer, service_role, as the editor does): someone else's
--   book, a draft, a free book, a price under 99 or not below the
--   normal price, a first day in the past, a last day before the first,
--   more than 30 days, a book live for under 30 days (and its sale
--   allowed from its 30th day); then a sale today: the state,
--   public_books, the normal price locked (LB541), a running sale keeps
--   its first day, ending it, 30 days before the next, the price
--   unlocked and stamped.
-- * part3 staff: catalog.feature only (a moderator is refused), the
--   audit log, a planned staff sale the author can't change but can
--   cancel, a cancelled sale that never ran leaves no gap, staff can't
--   change an author's sale (1b, 'author_sale') but can end it, a
--   planned sale is not public but locks the price.
-- * part4 checkout charges the sale price, refuses a promo code during a
--   sale before any change, and charges the normal price again once the
--   sale ends (an unopened sale-price intent is replaced); a sale row
--   not below the normal price is ignored everywhere.
-- * part5 the table's own checks.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/125_book_sale_prices.test.sql
--
-- Against the BASE schema it fails at its fixtures (no column
-- price_all_changed_at): the negative control. Everything runs inside
-- one transaction and is rolled back. now() is fixed for the transaction, so "today" is one
-- Tirana day throughout; sales that ran in the past are written
-- directly into book_sales.
begin;

set local client_min_messages = warning;

create table pg_temp.assertions_run (n integer not null);
insert into pg_temp.assertions_run values (0);
grant select, update on pg_temp.assertions_run to anon, authenticated;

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

create function pg_temp.cols(p_rel text) returns text
  language sql stable as $$
  select string_agg(attname, ',' order by attnum)
    from pg_catalog.pg_attribute
   where attrelid = p_rel::regclass and attnum > 0 and not attisdropped;
$$;

create function pg_temp.today() returns date
  language sql stable as $$ select (now() at time zone 'Europe/Tirane')::date $$;

-- Accounts: authors A and B, readers R and S, admin S1, moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1250000-0000-4000-8000-00000000000a', 'p125-a@test', now(), '{"role":"author","display_name":"P125 Author A"}'),
  ('e1250000-0000-4000-8000-00000000000b', 'p125-b@test', now(), '{"role":"author","display_name":"P125 Author B"}'),
  ('e1250000-0000-4000-8000-0000000000aa', 'p125-r@test', now(), '{"role":"reader","display_name":"P125 R"}'),
  ('e1250000-0000-4000-8000-0000000000f1', 'p125-s1@test', now(), '{"role":"reader","display_name":"P125 Admin"}'),
  ('e1250000-0000-4000-8000-0000000000f3', 'p125-m@test', now(), '{"role":"reader","display_name":"P125 Mod"}');

insert into public.staff_members (user_id, role) values
  ('e1250000-0000-4000-8000-0000000000f1', 'admin'),
  ('e1250000-0000-4000-8000-0000000000f3', 'moderator');

-- P: live 60 days, 399 lek. N: live 5 days. Q: draft. F: free.
-- T: staff's book (author A). C: the checkout book, 500 lek.
insert into public.books (id, author_id, title, status, price_all, published_at) values
  ('e1251000-0000-4000-8000-0000000000b1', 'e1250000-0000-4000-8000-00000000000a', 'P125 P', 'published', 399, now() - interval '60 days'),
  ('e1251000-0000-4000-8000-0000000000b2', 'e1250000-0000-4000-8000-00000000000a', 'P125 N', 'published', 399, now() - interval '5 days'),
  ('e1251000-0000-4000-8000-0000000000b3', 'e1250000-0000-4000-8000-00000000000a', 'P125 Q', 'draft', 399, null),
  ('e1251000-0000-4000-8000-0000000000b4', 'e1250000-0000-4000-8000-00000000000a', 'P125 F', 'published', 0, now() - interval '60 days'),
  ('e1251000-0000-4000-8000-0000000000b5', 'e1250000-0000-4000-8000-00000000000a', 'P125 T', 'published', 399, now() - interval '60 days'),
  ('e1251000-0000-4000-8000-0000000000b6', 'e1250000-0000-4000-8000-00000000000a', 'P125 C', 'published', 500, now() - interval '60 days');

-- New rows get price_all_changed_at = now(); these books' prices are
-- as old as their release (what the migration's backfill does).
update public.books set price_all_changed_at = coalesce(published_at, created_at)
 where id::text like 'e1251000-%';
-- N's price was set while it was still a draft, 50 days ago, before it
-- went live 5 days ago. So only the 30-days-after-release rule (sp3 a,
-- sp9 a) holds its first sale back: deleting that rule fails part2.
update public.books set price_all_changed_at = now() - interval '50 days'
 where id = 'e1251000-0000-4000-8000-0000000000b2';

insert into public.discount_codes (id, author_id, book_id, code, percent_off) values
  ('e1252000-0000-4000-8000-0000000000c1', 'e1250000-0000-4000-8000-00000000000a', 'e1251000-0000-4000-8000-0000000000b6', 'TEN', 10);

-- Author A's calls.
create function pg_temp.a_set(p_book text, p_price integer, p_first date, p_last date) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-00000000000a',
    format('select public.set_book_sale(%L::uuid, %s, %L::date, %L::date)', p_book, p_price, p_first, p_last));
$$;
create function pg_temp.a_end(p_book text) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-00000000000a',
    format('select public.end_book_sale(%L::uuid)', p_book));
$$;
create function pg_temp.a_state(p_book text) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-00000000000a',
    format($q$select coalesce(string_agg(concat_ws('|', normal_price_all, earliest_first_day, coalesce(sale_price_all::text, '-'),
                 coalesce(first_day::text, '-'), coalesce(last_day::text, '-'), coalesce(set_by, '-'), coalesce(status, '-')), ';'), '<none>')
              from public.book_sale_state(%L::uuid)$q$, p_book));
$$;
create function pg_temp.s_set(p_sub text, p_book text, p_price integer, p_first date, p_last date) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', p_sub,
    format('select public.staff_set_book_sale(%L::uuid, %s, %L::date, %L::date)', p_book, p_price, p_first, p_last));
$$;
create function pg_temp.pub(p_book text) returns text
  language sql as $$
  select pg_temp.value_as('anon', null,
    format($q$select concat_ws('|', price_all, coalesce(sale_price_all::text, '-'), coalesce(sale_ends_on::text, '-'),
                  case when sale_last_ended_at is null then 'never' else 'ended' end)
              from public.public_books where id = %L::uuid$q$, p_book));
$$;

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_fn text;
begin
  perform pg_temp.assert(
    (select data_type || '|' || is_nullable || '|' || coalesce(column_default, '<none>')
       from information_schema.columns
      where table_schema = 'public' and table_name = 'books' and column_name = 'price_all_changed_at')
    = 'timestamp with time zone|NO|now()',
    'part1: books.price_all_changed_at is timestamptz, not null, default now()');

  perform pg_temp.assert(
    (select relrowsecurity from pg_catalog.pg_class where oid = 'public.book_sales'::regclass)
    and not has_table_privilege('anon', 'public.book_sales', 'SELECT')
    and not has_table_privilege('authenticated', 'public.book_sales', 'SELECT')
    and not has_table_privilege('authenticated', 'public.book_sales', 'INSERT')
    and not has_table_privilege('authenticated', 'public.book_sales', 'UPDATE'),
    'part1: book_sales has RLS on and nothing for anon or authenticated');

  foreach v_fn in array array[
    'public.book_sale_state(uuid)', 'public.staff_book_sale_state(uuid)',
    'public.set_book_sale(uuid,integer,date,date)', 'public.end_book_sale(uuid)',
    'public.staff_set_book_sale(uuid,integer,date,date)', 'public.staff_end_book_sale(uuid)'] loop
    perform pg_temp.assert(
      has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('public', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s is definer, empty search_path, authenticated only', v_fn));
  end loop;

  foreach v_fn in array array[
    'public.book_sale_state_for(uuid)', 'public.book_sale_save(uuid,integer,date,date,text,uuid)',
    'public.book_sale_end(uuid,text)', 'public.books_price_all_sale_guard()'] loop
    perform pg_temp.assert(
      not has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('public', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s is definer, empty search_path, callable by nobody', v_fn));
  end loop;

  perform pg_temp.assert(pg_temp.cols('public.public_books') like '%,only_on_librum,sale_price_all,sale_ends_on,sale_last_ended_at',
    'part1: public_books ends with sale_price_all, sale_ends_on, sale_last_ended_at');
  perform pg_temp.assert(has_table_privilege('anon', 'public.public_books', 'SELECT')
    and not has_table_privilege('anon', 'public.public_books', 'UPDATE'),
    'part1: public_books keeps its grants');
end $$;

-- ============================================================
-- Part 2: the author's rules.
-- ============================================================
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-00000000000b',
    format('select public.set_book_sale(%L::uuid, 299, %L::date, %L::date)',
           'e1251000-0000-4000-8000-0000000000b1', pg_temp.today(), pg_temp.today() + 6)) = 'not_found',
  'part2: another author''s book is not_found');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-00000000000b',
    $q$select count(*)::text from public.book_sale_state('e1251000-0000-4000-8000-0000000000b1')$q$) = '0',
  'part2: another author reads no state');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b3', 299, pg_temp.today(), pg_temp.today() + 6) = 'not_published',
  'part2: a draft can''t have a sale');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b4', 299, pg_temp.today(), pg_temp.today() + 6) = 'not_paid',
  'part2: a free book can''t have a sale');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b4') = '<none>',
  'part2: a free book has no sale box');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 98, pg_temp.today(), pg_temp.today() + 6) = 'price_invalid',
  'part2: 98 lek is refused');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 399, pg_temp.today(), pg_temp.today() + 6) = 'price_not_below',
  'part2: the normal price is not a sale');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 299, pg_temp.today() - 1, pg_temp.today() + 6) = 'first_day_past',
  'part2: a first day before today is refused');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 299, pg_temp.today() + 3, pg_temp.today() + 2) = 'last_before_first',
  'part2: a last day before the first is refused');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 299, pg_temp.today(), pg_temp.today() + 30) = 'too_long',
  'part2: 31 days is too long');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b2')
  = concat_ws('|', 399, ((now() - interval '5 days') at time zone 'Europe/Tirane')::date + 30, '-', '-', '-', '-', '-'),
  'part2: a book live 5 days may start a sale 30 days after it went live');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b2', 299, pg_temp.today(), pg_temp.today() + 6) = 'too_soon',
  'part2: a sale before that is too_soon');
select pg_temp.assert(not exists (select 1 from public.book_sales where book_id::text like 'e1251000-%'),
  'part2: nothing refused was saved');
select pg_temp.assert(
  pg_temp.a_set('e1251000-0000-4000-8000-0000000000b2', 299,
                ((now() - interval '5 days') at time zone 'Europe/Tirane')::date + 30,
                ((now() - interval '5 days') at time zone 'Europe/Tirane')::date + 36) = 'ok',
  'part2: the new book''s sale may start on its 30th day after going live');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b2') like '%|author|planned',
  'part2: that sale is planned');
select pg_temp.assert(pg_temp.a_end('e1251000-0000-4000-8000-0000000000b2') = 'ok',
  'part2: and cancelled again');

select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 299, pg_temp.today(), pg_temp.today() + 29) = 'ok',
  'part2: 30 days from today at 299 lek is saved');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b1')
  = concat_ws('|', 399, pg_temp.today(), 299, pg_temp.today(), pg_temp.today() + 29, 'author', 'on'),
  'part2: the state shows the sale on, set by the author');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b1') = concat_ws('|', 399, 299, pg_temp.today() + 29, 'never'),
  'part2: public_books shows the sale price and its last day');
select pg_temp.assert(
  pg_temp.value_as('service_role', null,
    $q$update public.books set price_all = 499 where id = 'e1251000-0000-4000-8000-0000000000b1' returning 'changed'$q$) like 'LB541:%',
  'part2: the normal price can''t change during a sale (LB541)');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 249, pg_temp.today() + 1, pg_temp.today() + 5) = 'first_day_past',
  'part2: a running sale keeps its first day');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 249, pg_temp.today(), pg_temp.today() + 5) = 'ok',
  'part2: a running sale''s price and last day change');
select pg_temp.assert((select count(*) from public.book_sales where book_id = 'e1251000-0000-4000-8000-0000000000b1') = 1,
  'part2: one sale per book: the change updated the same row');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b1') = concat_ws('|', 399, 249, pg_temp.today() + 5, 'never'),
  'part2: public_books shows the changed sale');

select pg_temp.assert(pg_temp.a_end('e1251000-0000-4000-8000-0000000000b1') = 'ok', 'part2: the author ends the sale');
select pg_temp.assert(pg_temp.a_end('e1251000-0000-4000-8000-0000000000b1') = 'no_sale', 'part2: nothing left to end');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b1') = concat_ws('|', 399, '-', '-', 'ended'),
  'part2: public_books: no sale, and when the last one ended');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b1')
  = concat_ws('|', 399, pg_temp.today() + 30, '-', '-', '-', '-', '-'),
  'part2: the next sale may start 30 days after this one ended');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b1', 299, pg_temp.today() + 29, pg_temp.today() + 35) = 'too_soon',
  'part2: a day earlier is too_soon');
select pg_temp.assert(
  pg_temp.value_as('service_role', null,
    $q$update public.books set price_all = 499 where id = 'e1251000-0000-4000-8000-0000000000b1' returning 'changed'$q$) = 'changed',
  'part2: after the sale the normal price changes again');
select pg_temp.assert(
  (select price_all_changed_at = now() from public.books where id = 'e1251000-0000-4000-8000-0000000000b1'),
  'part2: the change is stamped');
select pg_temp.assert(
  (select price_all_changed_at from public.books where id = 'e1251000-0000-4000-8000-0000000000b5') < now() - interval '59 days',
  'part2: other books keep their stamp');

-- ============================================================
-- Part 3: staff.
-- ============================================================
select pg_temp.assert(
  pg_temp.s_set('e1250000-0000-4000-8000-0000000000f3', 'e1251000-0000-4000-8000-0000000000b5', 299, pg_temp.today() + 2, pg_temp.today() + 8)
  like '%not authorized%',
  'part3: a moderator can''t set a sale');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-0000000000f3',
    $q$select count(*)::text from public.staff_book_sale_state('e1251000-0000-4000-8000-0000000000b5')$q$) like '%not authorized%',
  'part3: a moderator can''t read a sale');
select pg_temp.assert(
  pg_temp.s_set('e1250000-0000-4000-8000-0000000000f1', 'e1251000-0000-4000-8000-0000000000b5', 299, pg_temp.today() + 2, pg_temp.today() + 8) = 'ok',
  'part3: an admin sets a planned sale');
select pg_temp.assert(
  (select count(*) from public.admin_audit_log
    where action = 'book.sale_set' and target_id = 'e1251000-0000-4000-8000-0000000000b5'
      and actor_id = 'e1250000-0000-4000-8000-0000000000f1'
      and metadata = jsonb_build_object('sale_price_all', 299, 'first_day', pg_temp.today() + 2, 'last_day', pg_temp.today() + 8)) = 1,
  'part3: the audit log has it');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b5')
  = concat_ws('|', 399, pg_temp.today(), 299, pg_temp.today() + 2, pg_temp.today() + 8, 'staff', 'planned'),
  'part3: the author sees the planned staff sale');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b5') = concat_ws('|', 399, '-', '-', 'never'),
  'part3: a planned sale is not public');
select pg_temp.assert(
  pg_temp.value_as('service_role', null,
    $q$update public.books set price_all = 499 where id = 'e1251000-0000-4000-8000-0000000000b5' returning 'changed'$q$) like 'LB541:%',
  'part3: a planned sale already locks the normal price');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b5', 199, pg_temp.today() + 2, pg_temp.today() + 8) = 'staff_sale',
  'part3: the author can''t change a staff sale');
select pg_temp.assert(pg_temp.a_end('e1251000-0000-4000-8000-0000000000b5') = 'ok',
  'part3: the author can cancel a staff sale');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b5')
  = concat_ws('|', 399, pg_temp.today(), '-', '-', '-', '-', '-'),
  'part3: a sale cancelled before its first day leaves no 30-day gap');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b5') = concat_ws('|', 399, '-', '-', 'never'),
  'part3: a cancelled sale never ran');
select pg_temp.assert(pg_temp.a_set('e1251000-0000-4000-8000-0000000000b5', 349, pg_temp.today(), pg_temp.today() + 3) = 'ok',
  'part3: the author sets a sale');
-- 1b (Renato 2026-11-28): staff can't change an author's sale.
select pg_temp.assert(
  pg_temp.s_set('e1250000-0000-4000-8000-0000000000f1', 'e1251000-0000-4000-8000-0000000000b5', 199, pg_temp.today(), pg_temp.today() + 9) = 'author_sale',
  'part3: staff can''t change the author''s sale (author_sale)');
select pg_temp.assert(pg_temp.a_state('e1251000-0000-4000-8000-0000000000b5')
  = concat_ws('|', 399, pg_temp.today(), 349, pg_temp.today(), pg_temp.today() + 3, 'author', 'on'),
  'part3: the author''s sale is unchanged');
select pg_temp.assert(
  (select count(*) from public.admin_audit_log where action = 'book.sale_set' and target_id = 'e1251000-0000-4000-8000-0000000000b5') = 1,
  'part3: a refused staff change writes no audit row');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-0000000000f1',
    $q$select public.staff_end_book_sale('e1251000-0000-4000-8000-0000000000b5')$q$) = 'ok',
  'part3: staff end a sale');
select pg_temp.assert(
  exists (select 1 from public.admin_audit_log where action = 'book.sale_ended' and target_id = 'e1251000-0000-4000-8000-0000000000b5'),
  'part3: ending it is audited');

-- ============================================================
-- Part 4: checkout.
-- ============================================================
create function pg_temp.quote(p_code text) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1250000-0000-4000-8000-0000000000aa',
    format($q$select concat_ws('|', coalesce(price_cents_at_checkout::text, '-'), quote_status)
              from public.create_book_checkout_intent('e1251000-0000-4000-8000-0000000000b6'::uuid, %L)$q$, p_code));
$$;

select pg_temp.assert(pg_temp.quote(null) = '50000|minted', 'part4: without a sale, the normal price');
select pg_temp.assert(pg_temp.quote('TEN') = '45000|minted', 'part4: without a sale, a code still works');
insert into public.book_sales (book_id, sale_price_all, first_day, last_day, set_by)
values ('e1251000-0000-4000-8000-0000000000b6', 250, pg_temp.today() - 2, pg_temp.today() + 3, 'author');
select pg_temp.assert(pg_temp.quote(null) = '25000|minted', 'part4: during a sale, the sale price');
select pg_temp.assert(pg_temp.quote(null) = '25000|reused', 'part4: the sale-price quote is reused');
create temp table p125_before as
  select id, superseded_at from public.book_checkout_intents where book_id = 'e1251000-0000-4000-8000-0000000000b6';
select pg_temp.assert(pg_temp.quote('TEN') = '-|discount_not_applicable', 'part4: no promo code during a sale');
select pg_temp.assert(
  (select count(*) from public.book_checkout_intents i
     join p125_before b on b.id = i.id and b.superseded_at is not distinct from i.superseded_at
    where i.book_id = 'e1251000-0000-4000-8000-0000000000b6')
  = (select count(*) from public.book_checkout_intents where book_id = 'e1251000-0000-4000-8000-0000000000b6'),
  'part4: the refused code changed no intent');
update public.book_sales set ended_at = now() - interval '1 second', ended_by = 'author'
 where book_id = 'e1251000-0000-4000-8000-0000000000b6';
select pg_temp.assert(pg_temp.quote(null) = '50000|minted', 'part4: after the sale, an unopened sale quote is replaced at the normal price');

insert into public.book_sales (book_id, sale_price_all, first_day, last_day, set_by)
values ('e1251000-0000-4000-8000-0000000000b4', 99, pg_temp.today(), pg_temp.today() + 3, 'staff');
select pg_temp.assert(pg_temp.pub('e1251000-0000-4000-8000-0000000000b4') = concat_ws('|', 0, '-', '-', 'never'),
  'part4: a sale row not below the normal price is not shown');

-- ============================================================
-- Part 5: the table's own checks.
-- ============================================================
do $$
declare
  v_bad text;
begin
  foreach v_bad in array array[
    '98, current_date, current_date',
    '100001, current_date, current_date',
    '200, current_date, current_date - 1',
    '200, current_date, current_date + 30'] loop
    begin
      execute format($q$insert into public.book_sales (book_id, sale_price_all, first_day, last_day, set_by)
                        values ('e1251000-0000-4000-8000-0000000000b2', %s, 'author')$q$, v_bad);
      perform pg_temp.assert(false, format('part5: %s should be refused', v_bad));
    exception when check_violation then
      perform pg_temp.assert(true, format('part5: %s refused by a check', v_bad));
    end;
  end loop;
  begin
    insert into public.book_sales (book_id, sale_price_all, first_day, last_day, set_by, ended_at)
    values ('e1251000-0000-4000-8000-0000000000b2', 200, current_date, current_date, 'author', now());
    perform pg_temp.assert(false, 'part5: ended_at without ended_by should be refused');
  exception when check_violation then
    perform pg_temp.assert(true, 'part5: ended_at needs ended_by');
  end;
end $$;

select pg_temp.assert((select n from pg_temp.assertions_run) = 76, 'all 76 assertions ran');

rollback;
