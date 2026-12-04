-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for PUB build 1 part 2
-- (supabase/migrations/20261204170000_librum_publisher_part2.sql,
-- Renato 2026-12-04, lp2-1 a, lp2-2 a).
--
-- * part1 shapes and grants: the new functions are definer, empty
--   search_path, service_role only; push_preorder_release_date keeps
--   its grant (authenticated only); the trigger is on account_suspensions.
-- * part2 record_librum_staff_action: the seven new actions are taken,
--   unknown ones still refused.
-- * part3 push_preorder_release_date_for: the service role moves a
--   Librum pre-order's date, never another author's; the author wrapper
--   still moves the author's own and nobody else's; the one-move rule
--   still holds.
-- * part4 the sale box: state, save (as the author's sale, staff as
--   set_by_user) and end, for Librum books only; Owner/Admin only.
-- * part5 the Librum account is never suspended, also by
--   admin_suspend_account; other accounts still are.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/129_librum_publisher_part2.test.sql
--
-- Against the BASE schema (staging b149716) it fails at part1 (no
-- push_preorder_release_date_for): the negative control. Everything runs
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
  ('e1290000-0000-4000-8000-00000000000a', 'p129-a@test', now(), '{"display_name":"P129 Author A"}'),
  ('e1290000-0000-4000-8000-0000000000b1', 'p129-l@test', now(), '{"display_name":"P129 L"}'),
  ('e1290000-0000-4000-8000-0000000000f0', 'p129-o@test', now(), '{"display_name":"P129 Owner"}'),
  ('e1290000-0000-4000-8000-0000000000f1', 'p129-d@test', now(), '{"display_name":"P129 Admin"}'),
  ('e1290000-0000-4000-8000-0000000000f3', 'p129-m@test', now(), '{"display_name":"P129 Mod"}');

update public.profiles set role = 'author', public_author_name = 'P129 Author A'
 where id = 'e1290000-0000-4000-8000-00000000000a';

insert into public.staff_members (user_id, role) values
  ('e1290000-0000-4000-8000-0000000000f0', 'owner'),
  ('e1290000-0000-4000-8000-0000000000f1', 'admin'),
  ('e1290000-0000-4000-8000-0000000000f3', 'moderator');

-- Tirana's today plus n days, callable inside the role-switched calls
-- (public.tirana_today is not granted to these roles).
create function pg_temp.d(p_days integer) returns date
  language sql stable as $$ select (now() at time zone 'Europe/Tirane')::date + p_days $$;

create function pg_temp.svc(p_sql text) returns text
  language sql as $$ select pg_temp.value_as('service_role', null, p_sql) $$;

select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1290000-0000-4000-8000-0000000000b1', 'e1290000-0000-4000-8000-0000000000f0')$q$) = 'created',
  'setup: the Librum account is made');

-- Books: L1 Librum live paid (60 days), A1 author's live paid, LP Librum
-- pre-order, AP author's pre-order, LP2 Librum pre-order already moved.
insert into public.books (id, author_id, title, status, price_all, published_at) values
  ('e1291000-0000-4000-8000-0000000000b1', 'e1290000-0000-4000-8000-0000000000b1', 'P129 L1', 'published', 499, now() - interval '60 days'),
  ('e1291000-0000-4000-8000-0000000000a1', 'e1290000-0000-4000-8000-00000000000a', 'P129 A1', 'published', 499, now() - interval '60 days');
update public.books set price_all_changed_at = published_at where id::text like 'e1291000-%';

select set_config('librum.preorder_write', 'on', true);
insert into public.books (id, author_id, title, status, price_all, release_date, preorder_listed_at, preorder_count, preorder_slip_used) values
  ('e1291000-0000-4000-8000-0000000000b2', 'e1290000-0000-4000-8000-0000000000b1', 'P129 LP', 'preorder', 399, pg_temp.d(20), now(), 1, false),
  ('e1291000-0000-4000-8000-0000000000b3', 'e1290000-0000-4000-8000-0000000000b1', 'P129 LP2', 'preorder', 399, pg_temp.d(20), now(), 1, true),
  ('e1291000-0000-4000-8000-0000000000a2', 'e1290000-0000-4000-8000-00000000000a', 'P129 AP', 'preorder', 399, pg_temp.d(20), now(), 1, false);
select set_config('librum.preorder_write', '', true);

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.push_preorder_release_date_for(uuid,date,uuid)',
    'public.librum_book_sale_state(uuid)',
    'public.librum_set_book_sale(uuid,integer,date,date,uuid)',
    'public.librum_end_book_sale(uuid)',
    'public.record_librum_staff_action(uuid,text,uuid,jsonb)'] loop
    perform pg_temp.assert(
      has_function_privilege('service_role', v_fn, 'EXECUTE')
      and not has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('public', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s is definer, empty search_path, service_role only', v_fn));
  end loop;

  perform pg_temp.assert(
    has_function_privilege('authenticated', 'public.push_preorder_release_date(uuid,date)', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.push_preorder_release_date(uuid,date)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.push_preorder_release_date(uuid,date)', 'EXECUTE')
    and not has_function_privilege('public', 'public.push_preorder_release_date(uuid,date)', 'EXECUTE'),
    'part1: push_preorder_release_date keeps its grant (authenticated only)');

  perform pg_temp.assert(
    not has_function_privilege('service_role', 'public.refuse_librum_account_suspension()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.refuse_librum_account_suspension()', 'EXECUTE')
    and not has_function_privilege('public', 'public.refuse_librum_account_suspension()', 'EXECUTE')
    and exists (select 1 from pg_catalog.pg_trigger t
                 where t.tgrelid = 'public.account_suspensions'::regclass
                   and t.tgname = 'account_suspensions_refuse_librum_account'
                   and t.tgfoid = 'public.refuse_librum_account_suspension()'::regprocedure
                   and not t.tgisinternal and t.tgenabled = 'O'),
    'part1: the refusal trigger is on account_suspensions and its function is callable by nobody');
end;
$$;

-- ============================================================
-- Part 2: the audit actions.
-- ============================================================
do $$
declare
  v_action text;
begin
  foreach v_action in array array['librum.book_changes_discarded', 'librum.book_unpublished', 'librum.book_deleted',
    'librum.preorder_cancelled', 'librum.preorder_date_moved', 'librum.sale_saved', 'librum.sale_ended'] loop
    perform pg_temp.assert(
      pg_temp.svc(format($q$select public.record_librum_staff_action('e1290000-0000-4000-8000-0000000000f1', %L,
                  'e1291000-0000-4000-8000-0000000000b1', '{"x":1}')::text$q$, v_action)) = '',
      format('part2: %s is recorded', v_action));
    perform pg_temp.assert(
      exists (select 1 from public.admin_audit_log
               where action = v_action and actor_id = 'e1290000-0000-4000-8000-0000000000f1'
                 and target_type = 'books' and target_id = 'e1291000-0000-4000-8000-0000000000b1'),
      format('part2: %s is a books row with the staff member', v_action));
  end loop;
end;
$$;
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1290000-0000-4000-8000-0000000000f0', 'librum.book_burned',
                 'e1291000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '%invalid action%',
  'part2: an unknown action is still refused');
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1290000-0000-4000-8000-0000000000f3', 'librum.book_deleted',
                 'e1291000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '%not authorized%',
  'part2: a moderator is still refused');
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1290000-0000-4000-8000-0000000000f0', 'librum.author_name_saved',
                 'e1291000-0000-4000-8000-0000000000b1', '{}')::text$q$) = '',
  'part2: part 1 actions are still taken');
-- A separate statement, so it sees the row the call wrote.
select pg_temp.assert(
  exists (select 1 from public.admin_audit_log where action = 'librum.author_name_saved' and target_type = 'pen_names'),
  'part2: part 1 actions keep their target types');

-- ============================================================
-- Part 3: the pre-order date.
-- ============================================================
select pg_temp.assert(
  pg_temp.svc($q$select public.push_preorder_release_date_for('e1291000-0000-4000-8000-0000000000b2', pg_temp.d(25),
                 'e1290000-0000-4000-8000-0000000000b1')::text$q$) = (pg_temp.d(25))::text,
  'part3: the service role moves a Librum pre-order''s date');
select pg_temp.assert(
  (select release_date = pg_temp.d(25) and preorder_slip_used from public.books where id = 'e1291000-0000-4000-8000-0000000000b2'),
  'part3: the date moved and the one move is used');
select pg_temp.assert(
  pg_temp.svc($q$select public.push_preorder_release_date_for('e1291000-0000-4000-8000-0000000000b3', pg_temp.d(25),
                 'e1290000-0000-4000-8000-0000000000b1')::text$q$) like 'LB504:%',
  'part3: a second move is still refused (LB504)');
select pg_temp.assert(
  pg_temp.svc($q$select public.push_preorder_release_date_for('e1291000-0000-4000-8000-0000000000a2', pg_temp.d(25),
                 'e1290000-0000-4000-8000-00000000000a')::text$q$) like '%no book found%',
  'part3: the service role cannot move another author''s pre-order');
select pg_temp.assert(
  pg_temp.svc($q$select public.push_preorder_release_date_for('e1291000-0000-4000-8000-0000000000a2', pg_temp.d(25),
                 'e1290000-0000-4000-8000-0000000000b1')::text$q$) like '%no book found%',
  'part3: nor an author''s pre-order named as the Librum account''s');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-00000000000a',
    $q$select public.push_preorder_release_date_for('e1291000-0000-4000-8000-0000000000a2', pg_temp.d(25),
       'e1290000-0000-4000-8000-00000000000a')::text$q$) like '42501:%',
  'part3: authenticated cannot call the _for function');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-00000000000a',
    $q$select public.push_preorder_release_date('e1291000-0000-4000-8000-0000000000b3', pg_temp.d(25))::text$q$) like '%no book found%',
  'part3: the wrapper refuses another author''s pre-order');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-00000000000a',
    $q$select public.push_preorder_release_date('e1291000-0000-4000-8000-0000000000a2', pg_temp.d(21))::text$q$) = (pg_temp.d(21))::text,
  'part3: the author still moves their own pre-order through the wrapper');
select pg_temp.assert(
  pg_temp.value_as('anon', null,
    $q$select public.push_preorder_release_date('e1291000-0000-4000-8000-0000000000a2', pg_temp.d(22))::text$q$) like '42501:%',
  'part3: anon cannot call the wrapper');

-- ============================================================
-- Part 4: the sale box.
-- ============================================================
select pg_temp.assert(
  pg_temp.svc($q$select normal_price_all::text from public.librum_book_sale_state('e1291000-0000-4000-8000-0000000000b1')$q$) = '499',
  'part4: the state of a Librum book');
select pg_temp.assert(
  pg_temp.svc($q$select count(*)::text from public.librum_book_sale_state('e1291000-0000-4000-8000-0000000000a1')$q$) = '0',
  'part4: nothing for an author''s book');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_set_book_sale('e1291000-0000-4000-8000-0000000000a1', 299, pg_temp.d(1),
                 pg_temp.d(5), 'e1290000-0000-4000-8000-0000000000f1')$q$) = 'not_found',
  'part4: no sale on an author''s book');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_set_book_sale('e1291000-0000-4000-8000-0000000000b1', 299, pg_temp.d(1),
                 pg_temp.d(5), 'e1290000-0000-4000-8000-0000000000f3')$q$) like '%not authorized%',
  'part4: a moderator cannot set one');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_set_book_sale('e1291000-0000-4000-8000-0000000000b1', 600, pg_temp.d(1),
                 pg_temp.d(5), 'e1290000-0000-4000-8000-0000000000f1')$q$) = 'price_not_below',
  'part4: the author''s sale rules still apply');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_set_book_sale('e1291000-0000-4000-8000-0000000000b1', 299, pg_temp.d(1),
                 pg_temp.d(5), 'e1290000-0000-4000-8000-0000000000f1')$q$) = 'ok',
  'part4: an Admin sets a sale on a Librum book');
select pg_temp.assert(
  (select set_by = 'author' and set_by_user = 'e1290000-0000-4000-8000-0000000000f1' and sale_price_all = 299
     from public.book_sales where book_id = 'e1291000-0000-4000-8000-0000000000b1' and ended_at is null),
  'part4: it is the author''s sale, with the staff member as who set it');
select pg_temp.assert(
  pg_temp.svc($q$select sale_price_all::text || ' ' || set_by from public.librum_book_sale_state('e1291000-0000-4000-8000-0000000000b1')$q$) = '299 author',
  'part4: the state shows it');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_end_book_sale('e1291000-0000-4000-8000-0000000000a1')$q$) = 'not_found',
  'part4: an author''s sale is not ended here');
select pg_temp.assert(
  pg_temp.svc($q$select public.librum_end_book_sale('e1291000-0000-4000-8000-0000000000b1')$q$) = 'ok',
  'part4: the Librum sale ends');
select pg_temp.assert(
  (select ended_by = 'author' and ended_at is not null from public.book_sales where book_id = 'e1291000-0000-4000-8000-0000000000b1'),
  'part4: ended as the author''s');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-0000000000f0',
    $q$select public.librum_set_book_sale('e1291000-0000-4000-8000-0000000000b1', 299, pg_temp.d(1),
       pg_temp.d(5), 'e1290000-0000-4000-8000-0000000000f0')$q$) like '42501:%'
  and pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-0000000000f0',
    $q$select count(*)::text from public.librum_book_sale_state('e1291000-0000-4000-8000-0000000000b1')$q$) like '42501:%',
  'part4: authenticated, even the Owner, cannot call them');

-- ============================================================
-- Part 5: the Librum account is never suspended.
-- ============================================================
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-0000000000f0',
    $q$select public.admin_suspend_account('e1290000-0000-4000-8000-0000000000b1', 'P129 try')::text$q$) like 'LB542:%',
  'part5: admin_suspend_account refuses the Librum account (LB542)');
select pg_temp.assert(
  (select status from public.books where id = 'e1291000-0000-4000-8000-0000000000b1') = 'published'
  and (select status from public.books where id = 'e1291000-0000-4000-8000-0000000000b2') = 'preorder'
  and not exists (select 1 from public.account_suspensions where user_id = 'e1290000-0000-4000-8000-0000000000b1'),
  'part5: nothing changed: its books stay live, no suspension row');
do $$
begin
  begin
    insert into public.account_suspensions (user_id, reason, suspended_by)
    values ('e1290000-0000-4000-8000-0000000000b1', 'direct', 'e1290000-0000-4000-8000-0000000000f0');
    perform pg_temp.assert(false, 'part5: a direct insert is refused too');
  exception when sqlstate 'LB542' then
    perform pg_temp.assert(true, 'part5: a direct insert is refused too');
  end;
end;
$$;
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1290000-0000-4000-8000-0000000000f0',
    $q$select public.admin_suspend_account('e1290000-0000-4000-8000-00000000000a', 'P129 other')::text$q$) ~ '^[0-9a-f-]{36}$',
  'part5: another account is still suspended as before');
select pg_temp.assert(
  (select status from public.books where id = 'e1291000-0000-4000-8000-0000000000a1') = 'draft',
  'part5: and its live book goes off sale as before');

select pg_temp.assert((select n >= 40 from pg_temp.assertions_run), 'all assertions ran');

do $$ begin raise notice 'PASS: % assertions', (select n from pg_temp.assertions_run); end $$;

rollback;
