-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for the sale prices follow-up
-- (supabase/migrations/20261129180000_book_sale_owner_check_first.sql,
-- Renato n3 b + a, 2026-11-29): whose sale it is is checked before the
-- price and the days.
--
-- * part1 book_sale_save keeps its shape: definer, empty search_path,
--   callable by nobody.
-- * part2 an author changing a staff sale gets staff_sale, and staff
--   changing an author's sale get author_sale, whatever price or days
--   they type (too low, not below the normal price, no price, no days).
--   Nothing is written and no audit row appears.
-- * part3 every other case answers as before: with no sale, or on
--   one's own sale, a bad price is still price_invalid or
--   price_not_below.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/126_book_sale_owner_check_first.test.sql
--
-- Against the BASE schema (staging df9d426) it fails at part2's first
-- bad-price assert (price_invalid instead of staff_sale): the negative
-- control. Everything runs inside one transaction and is rolled back.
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

create function pg_temp.today() returns date
  language sql stable as $$ select (now() at time zone 'Europe/Tirane')::date $$;

-- Author A, admin S1.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1260000-0000-4000-8000-00000000000a', 'p126-a@test', now(), '{"role":"author","display_name":"P126 Author A"}'),
  ('e1260000-0000-4000-8000-0000000000f1', 'p126-s1@test', now(), '{"role":"reader","display_name":"P126 Admin"}');

insert into public.staff_members (user_id, role) values
  ('e1260000-0000-4000-8000-0000000000f1', 'admin');

-- All author A's, live 60 days, 399 lek. S: gets a staff sale.
-- U: gets an author sale. O: gets an author sale, for own-side checks.
-- Z: no sale.
insert into public.books (id, author_id, title, status, price_all, published_at) values
  ('e1261000-0000-4000-8000-0000000000b1', 'e1260000-0000-4000-8000-00000000000a', 'P126 S', 'published', 399, now() - interval '60 days'),
  ('e1261000-0000-4000-8000-0000000000b2', 'e1260000-0000-4000-8000-00000000000a', 'P126 U', 'published', 399, now() - interval '60 days'),
  ('e1261000-0000-4000-8000-0000000000b3', 'e1260000-0000-4000-8000-00000000000a', 'P126 Z', 'published', 399, now() - interval '60 days');

update public.books set price_all_changed_at = published_at
 where id::text like 'e1261000-%';

-- p_price and the days may be null: %L writes NULL.
create function pg_temp.a_set(p_book text, p_price integer, p_first date, p_last date) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1260000-0000-4000-8000-00000000000a',
    format('select public.set_book_sale(%L::uuid, %L::integer, %L::date, %L::date)', p_book, p_price, p_first, p_last));
$$;
create function pg_temp.s_set(p_book text, p_price integer, p_first date, p_last date) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1260000-0000-4000-8000-0000000000f1',
    format('select public.staff_set_book_sale(%L::uuid, %L::integer, %L::date, %L::date)', p_book, p_price, p_first, p_last));
$$;
create function pg_temp.sales(p_book text) returns text
  language sql as $$
  select coalesce(string_agg(concat_ws('|', sale_price_all, first_day, last_day, set_by, coalesce(ended_at::text, '-')), ';' order by created_at), '<none>')
    from public.book_sales where book_id = p_book::uuid;
$$;
create function pg_temp.audits(p_book text) returns bigint
  language sql as $$
  select count(*) from public.admin_audit_log where action = 'book.sale_set' and target_id = p_book::uuid;
$$;

-- ============================================================
-- Part 1: shape.
-- ============================================================
select pg_temp.assert(
  not has_function_privilege('authenticated', 'public.book_sale_save(uuid,integer,date,date,text,uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.book_sale_save(uuid,integer,date,date,text,uuid)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.book_sale_save(uuid,integer,date,date,text,uuid)', 'EXECUTE')
  and not has_function_privilege('public', 'public.book_sale_save(uuid,integer,date,date,text,uuid)', 'EXECUTE')
  and (select prosecdef and proconfig = array['search_path=""']
         from pg_catalog.pg_proc where oid = 'public.book_sale_save(uuid,integer,date,date,text,uuid)'::regprocedure),
  'part1: book_sale_save is definer, empty search_path, callable by nobody');

-- ============================================================
-- Part 2: whose sale it is comes first.
-- ============================================================
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b1', 299, pg_temp.today() + 2, pg_temp.today() + 8) = 'ok',
  'part2: staff set a planned sale on S');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b2', 349, pg_temp.today(), pg_temp.today() + 3) = 'ok',
  'part2: the author sets a running sale on U');

select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', 98, pg_temp.today() + 2, pg_temp.today() + 8) = 'staff_sale',
  'part2: author, staff sale, price under 99 -> staff_sale');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', 100001, pg_temp.today() + 2, pg_temp.today() + 8) = 'staff_sale',
  'part2: author, staff sale, price over 100000 -> staff_sale');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', 399, pg_temp.today() + 2, pg_temp.today() + 8) = 'staff_sale',
  'part2: author, staff sale, price not below -> staff_sale');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', null, pg_temp.today() + 2, pg_temp.today() + 8) = 'staff_sale',
  'part2: author, staff sale, no price -> staff_sale');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', 199, null, null) = 'staff_sale',
  'part2: author, staff sale, no days -> staff_sale');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b1', 199, pg_temp.today() - 1, pg_temp.today() + 8) = 'staff_sale',
  'part2: author, staff sale, first day past -> staff_sale (as before)');

select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', 98, pg_temp.today(), pg_temp.today() + 3) = 'author_sale',
  'part2: staff, author sale, price under 99 -> author_sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', 100001, pg_temp.today(), pg_temp.today() + 3) = 'author_sale',
  'part2: staff, author sale, price over 100000 -> author_sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', 399, pg_temp.today(), pg_temp.today() + 3) = 'author_sale',
  'part2: staff, author sale, price not below -> author_sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', null, pg_temp.today(), pg_temp.today() + 3) = 'author_sale',
  'part2: staff, author sale, no price -> author_sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', 199, null, null) = 'author_sale',
  'part2: staff, author sale, no days -> author_sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b2', 199, pg_temp.today() + 1, pg_temp.today() + 3) = 'author_sale',
  'part2: staff, author sale, first day moved -> author_sale (as before)');

select pg_temp.assert(pg_temp.sales('e1261000-0000-4000-8000-0000000000b1')
  = concat_ws('|', 299, pg_temp.today() + 2, pg_temp.today() + 8, 'staff', '-'),
  'part2: the staff sale is unchanged');
select pg_temp.assert(pg_temp.sales('e1261000-0000-4000-8000-0000000000b2')
  = concat_ws('|', 349, pg_temp.today(), pg_temp.today() + 3, 'author', '-'),
  'part2: the author''s sale is unchanged');
select pg_temp.assert(pg_temp.audits('e1261000-0000-4000-8000-0000000000b1') = 1,
  'part2: only the staff sale''s own save is audited on S');
select pg_temp.assert(pg_temp.audits('e1261000-0000-4000-8000-0000000000b2') = 0,
  'part2: refused staff changes on U write no audit row');

-- ============================================================
-- Part 3: every other case answers as before.
-- ============================================================
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b3', 98, pg_temp.today(), pg_temp.today() + 3) = 'price_invalid',
  'part3: author, no sale, price under 99 -> price_invalid');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b3', 399, pg_temp.today(), pg_temp.today() + 3) = 'price_not_below',
  'part3: author, no sale, price not below -> price_not_below');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b3', 199, null, null) = 'price_invalid',
  'part3: author, no sale, no days -> price_invalid');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b3', null, pg_temp.today(), pg_temp.today() + 3) = 'price_invalid',
  'part3: staff, no sale, no price -> price_invalid');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b3', 399, pg_temp.today(), pg_temp.today() + 3) = 'price_not_below',
  'part3: staff, no sale, price not below -> price_not_below');

select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b2', 98, pg_temp.today(), pg_temp.today() + 3) = 'price_invalid',
  'part3: author, own sale, price under 99 -> price_invalid');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b2', 399, pg_temp.today(), pg_temp.today() + 3) = 'price_not_below',
  'part3: author, own sale, price not below -> price_not_below');
select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b2', 199, pg_temp.today(), null) = 'price_invalid',
  'part3: author, own sale, no last day -> price_invalid');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b1', 98, pg_temp.today() + 2, pg_temp.today() + 8) = 'price_invalid',
  'part3: staff, own sale, price under 99 -> price_invalid');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b1', 399, pg_temp.today() + 2, pg_temp.today() + 8) = 'price_not_below',
  'part3: staff, own sale, price not below -> price_not_below');

select pg_temp.assert(pg_temp.a_set('e1261000-0000-4000-8000-0000000000b2', 299, pg_temp.today(), pg_temp.today() + 5) = 'ok',
  'part3: the author can still change their own running sale');
select pg_temp.assert(pg_temp.s_set('e1261000-0000-4000-8000-0000000000b1', 249, pg_temp.today() + 2, pg_temp.today() + 9) = 'ok',
  'part3: staff can still change their own planned sale');
select pg_temp.assert(pg_temp.sales('e1261000-0000-4000-8000-0000000000b2')
  = concat_ws('|', 299, pg_temp.today(), pg_temp.today() + 5, 'author', '-'),
  'part3: the author''s change is saved');
select pg_temp.assert(pg_temp.sales('e1261000-0000-4000-8000-0000000000b1')
  = concat_ws('|', 249, pg_temp.today() + 2, pg_temp.today() + 9, 'staff', '-'),
  'part3: the staff change is saved');
select pg_temp.assert(pg_temp.sales('e1261000-0000-4000-8000-0000000000b3') = '<none>',
  'part3: refused saves on Z wrote nothing');

select pg_temp.assert((select n from pg_temp.assertions_run) = 34, 'all 34 assertions before this one ran');

rollback;
