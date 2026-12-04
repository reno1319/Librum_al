-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for the Librum publisher account
-- (supabase/migrations/20261203210000_librum_publisher_account.sql,
-- PUB build 1 part 1, Renato 2026-12-03).
--
-- * part1 shapes and grants: the table and the new functions are closed
--   to anon and authenticated; the _for functions, the create and the
--   audit functions are service_role only; the three wrappers stay
--   authenticated only.
-- * part2 create_librum_publisher_account: Owner only, a brand-new
--   reader only, one account only (a second call says 'exists'); the
--   account becomes an author named Librum with its default pen name,
--   and the creation is in the audit log.
-- * part3 the author rule: the service role reads, sends and withdraws
--   for the Librum account's book only; never for another author's book;
--   authenticated cannot call the _for functions.
-- * part4 the wrappers: an author still sends, reads and withdraws their
--   own book exactly as before, and nobody else's.
-- * part5 record_librum_staff_action: Owner and Admin only, known
--   actions only, the right target type.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/128_librum_publisher_account.test.sql
--
-- Against the BASE schema (staging 7d9094d) it fails at part1 (no
-- librum_publisher_account table): the negative control. Everything runs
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

-- Accounts: author A, the future Librum account L, an older reader R,
-- owner O, admin D, moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1280000-0000-4000-8000-00000000000a', 'p128-a@test', now(), '{"display_name":"P128 Author A"}'),
  ('e1280000-0000-4000-8000-0000000000b1', 'p128-l@test', now(), '{"display_name":"P128 L"}'),
  ('e1280000-0000-4000-8000-0000000000aa', 'p128-r@test', now(), '{"display_name":"P128 R"}'),
  ('e1280000-0000-4000-8000-0000000000f0', 'p128-o@test', now(), '{"display_name":"P128 Owner"}'),
  ('e1280000-0000-4000-8000-0000000000f1', 'p128-d@test', now(), '{"display_name":"P128 Admin"}'),
  ('e1280000-0000-4000-8000-0000000000f3', 'p128-m@test', now(), '{"display_name":"P128 Mod"}');

update public.profiles set role = 'author', public_author_name = 'P128 Author A'
 where id = 'e1280000-0000-4000-8000-00000000000a';

insert into public.staff_members (user_id, role) values
  ('e1280000-0000-4000-8000-0000000000f0', 'owner'),
  ('e1280000-0000-4000-8000-0000000000f1', 'admin'),
  ('e1280000-0000-4000-8000-0000000000f3', 'moderator');

-- R already has a book (as a reader cannot, so it is an author row set
-- up here directly): not a new account.
insert into public.books (id, author_id, title, status)
values ('e1281000-0000-4000-8000-0000000000c9', 'e1280000-0000-4000-8000-00000000000a', 'P128 A other', 'draft');

-- A call and its checks run as separate statements, so the checks see
-- what the call wrote: keep() runs the call and stores its value.
create table pg_temp.last (v text);
create function pg_temp.keep(p_value text) returns void
  language sql as $$ delete from pg_temp.last; insert into pg_temp.last values (p_value) $$;
create function pg_temp.got() returns text
  language sql stable as $$ select v from pg_temp.last $$;

create function pg_temp.svc(p_sql text) returns text
  language sql as $$ select pg_temp.value_as('service_role', null, p_sql) $$;

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_fn text;
begin
  perform pg_temp.assert(
    (select relrowsecurity from pg_catalog.pg_class where oid = 'public.librum_publisher_account'::regclass)
    and not has_table_privilege('anon', 'public.librum_publisher_account', 'SELECT')
    and not has_table_privilege('authenticated', 'public.librum_publisher_account', 'SELECT')
    and not has_table_privilege('authenticated', 'public.librum_publisher_account', 'INSERT')
    and has_table_privilege('service_role', 'public.librum_publisher_account', 'SELECT')
    and not has_table_privilege('service_role', 'public.librum_publisher_account', 'INSERT')
    and not has_table_privilege('service_role', 'public.librum_publisher_account', 'UPDATE')
    and not has_table_privilege('service_role', 'public.librum_publisher_account', 'DELETE'),
    'part1: librum_publisher_account has RLS on, nothing for anon/authenticated, select only for service_role');

  foreach v_fn in array array[
    'public.create_librum_publisher_account(uuid,uuid)',
    'public.record_librum_staff_action(uuid,text,uuid,jsonb)',
    'public.book_review_state_for(uuid,uuid)',
    'public.request_book_review_for(uuid,uuid)',
    'public.withdraw_book_review_for(uuid,uuid)'] loop
    perform pg_temp.assert(
      has_function_privilege('service_role', v_fn, 'EXECUTE')
      and not has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('public', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s is definer, empty search_path, service_role only', v_fn));
  end loop;

  perform pg_temp.assert(
    not has_function_privilege('service_role', 'public.assert_book_author_caller(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.assert_book_author_caller(uuid)', 'EXECUTE')
    and not has_function_privilege('public', 'public.assert_book_author_caller(uuid)', 'EXECUTE'),
    'part1: assert_book_author_caller is callable by nobody directly');

  foreach v_fn in array array[
    'public.book_review_state(uuid)', 'public.request_book_review(uuid)', 'public.withdraw_book_review(uuid)'] loop
    perform pg_temp.assert(
      has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('service_role', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and not has_function_privilege('public', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_fn::regprocedure),
      format('part1: %s keeps its grants (authenticated only)', v_fn));
  end loop;

  perform pg_temp.assert(
    (select provolatile = 's' from pg_catalog.pg_proc where oid = 'public.book_review_state(uuid)'::regprocedure)
    and (select provolatile = 's' from pg_catalog.pg_proc where oid = 'public.book_review_state_for(uuid,uuid)'::regprocedure),
    'part1: book_review_state and its _for stay stable');
end;
$$;

-- ============================================================
-- Part 2: making the account.
-- ============================================================
select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000f1')$q$)
    like '%not authorized%',
  'part2: an Admin cannot make the Librum account');
select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-00000000000a')$q$)
    like '%not authorized%',
  'part2: a non-staff account cannot make it');
select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-00000000000a', 'e1280000-0000-4000-8000-0000000000f0')$q$)
    like '%not a new account%',
  'part2: an existing author is not a new account');
select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000f1', 'e1280000-0000-4000-8000-0000000000f0')$q$)
    like '%not a new account%',
  'part2: a staff member is not a new account');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-0000000000f0',
    $q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000f0')$q$)
    like '42501:%',
  'part2: authenticated (even the Owner) cannot call it');
select pg_temp.assert((select count(*) = 0 from public.librum_publisher_account), 'part2: nothing made by the refusals');

select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000f0')$q$)
    = 'created',
  'part2: the Owner makes the Librum account');
select pg_temp.assert(
  (select role = 'author' and display_name = 'Librum' and public_author_name = 'Librum'
     from public.profiles where id = 'e1280000-0000-4000-8000-0000000000b1'),
  'part2: the account is an author named Librum');
select pg_temp.assert(
  (select count(*) = 1 from public.pen_names
    where author_id = 'e1280000-0000-4000-8000-0000000000b1' and is_default and name = 'Librum'),
  'part2: it has its default pen name, Librum');
select pg_temp.assert(
  (select profile_id = 'e1280000-0000-4000-8000-0000000000b1' and created_by = 'e1280000-0000-4000-8000-0000000000f0'
     from public.librum_publisher_account),
  'part2: the one row names the account and who made it');
select pg_temp.assert(
  (select count(*) = 1 from public.admin_audit_log
    where action = 'librum.account_created' and actor_id = 'e1280000-0000-4000-8000-0000000000f0'
      and target_type = 'profiles' and target_id = 'e1280000-0000-4000-8000-0000000000b1'),
  'part2: the creation is in the audit log');
select pg_temp.keep(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1280000-0000-4000-8000-0000000000aa', 'e1280000-0000-4000-8000-0000000000f0')$q$));
select pg_temp.assert(
  pg_temp.got()
    = 'exists'
  and (select count(*) = 1 from public.librum_publisher_account)
  and (select role = 'reader' from public.profiles where id = 'e1280000-0000-4000-8000-0000000000aa'),
  'part2: a second call says exists and changes nobody');
select pg_temp.assert(
  pg_temp.svc($q$delete from public.profiles where id = 'e1280000-0000-4000-8000-0000000000b1' returning 'deleted'$q$) like '%:%',
  'part2: the Librum profile cannot be deleted while it is the account');

-- ============================================================
-- Fixtures for parts 3 and 4: a complete free draft for L and for A.
-- ============================================================
insert into public.books (id, author_id, title, description, price_all, status, file_path, cover_path, categories)
values
  ('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1', 'P128 Librum book',
   'About it.', 0, 'draft', 'e1280000-0000-4000-8000-0000000000b1/e1281000-0000-4000-8000-0000000000b1.epub',
   'e128000c-0000-4000-8000-0000000000b1/cover.jpg', array['Poezi']),
  ('e1281000-0000-4000-8000-0000000000a1', 'e1280000-0000-4000-8000-00000000000a', 'P128 A book',
   'About it.', 0, 'draft', 'e1280000-0000-4000-8000-00000000000a/e1281000-0000-4000-8000-0000000000a1.epub',
   'e128000c-0000-4000-8000-0000000000a1/cover.jpg', array['Poezi']),
  ('e1281000-0000-4000-8000-0000000000b2', 'e1280000-0000-4000-8000-0000000000b1', 'P128 Librum incomplete',
   'About it.', 0, 'draft', null, null, array['Poezi']);

insert into public.book_rights_declarations (book_id, book_title, author_id, author_public_name, basis, statement_version, statement_text)
select bo.id, bo.title, bo.author_id, 'P128', 'own_rights', 'v', 'Statement.'
  from public.books bo where bo.id in ('e1281000-0000-4000-8000-0000000000b1', 'e1281000-0000-4000-8000-0000000000a1');
insert into public.book_ai_disclosures (book_id, ai_used)
values ('e1281000-0000-4000-8000-0000000000b1', false), ('e1281000-0000-4000-8000-0000000000a1', false);

-- ============================================================
-- Part 3: the service role, for the Librum account only.
-- ============================================================
select pg_temp.assert(
  pg_temp.svc($q$select public.book_review_state_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')->>'pending'$q$)
    = 'false',
  'part3: the service role reads the Librum book''s review state');
select pg_temp.assert(
  pg_temp.svc($q$select public.book_review_state_for('e1281000-0000-4000-8000-0000000000a1', 'e1280000-0000-4000-8000-00000000000a')::text$q$)
    like '%no book found for this id%',
  'part3: the service role cannot read for another author');
select pg_temp.assert(
  pg_temp.svc($q$select public.book_review_state_for('e1281000-0000-4000-8000-0000000000a1', 'e1280000-0000-4000-8000-0000000000b1')::text$q$)
    like '%no book found for this id%',
  'part3: nor read another author''s book as the Librum account');
select pg_temp.keep(
  pg_temp.svc($q$select public.request_book_review_for('e1281000-0000-4000-8000-0000000000a1', 'e1280000-0000-4000-8000-00000000000a')::text$q$));
select pg_temp.assert(
  pg_temp.got()
    like '%no book found for this id%'
  and not exists (select 1 from public.book_reviews where book_id = 'e1281000-0000-4000-8000-0000000000a1'),
  'part3: the service role cannot send another author''s book');
select pg_temp.assert(
  pg_temp.svc($q$select public.request_book_review_for(null, null)::text$q$) like '%not authenticated%',
  'part3: no author, no send');
select pg_temp.assert(
  pg_temp.svc($q$select public.request_book_review_for('e1281000-0000-4000-8000-0000000000b2', 'e1280000-0000-4000-8000-0000000000b1')::text$q$)
    like '%needs a manuscript, a cover and the AI answer%',
  'part3: the Librum account gets the same completeness refusal as an author');
select pg_temp.keep(
  pg_temp.svc($q$select (public.request_book_review_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1') is not null)::text$q$));
select pg_temp.assert(
  pg_temp.got()
    = 'true'
  and (select status = 'pending' and author_id = 'e1280000-0000-4000-8000-0000000000b1'
         from public.book_reviews where book_id = 'e1281000-0000-4000-8000-0000000000b1'),
  'part3: the service role sends the Librum book for review');
select pg_temp.assert(
  pg_temp.svc($q$select public.book_review_state_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')->>'pending'$q$)
    = 'true',
  'part3: its state reads pending');
select pg_temp.assert(
  pg_temp.svc($q$select public.request_book_review_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')::text$q$)
    like '%already waiting for review%',
  'part3: a second send is refused as for authors');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-0000000000b1',
    $q$select public.request_book_review_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')::text$q$)
    like '42501:%',
  'part3: authenticated cannot call the _for functions');
select pg_temp.keep(
  pg_temp.svc($q$select public.withdraw_book_review_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')::text$q$));
select pg_temp.assert(
  pg_temp.got()
    is not distinct from ''
  and (select status = 'withdrawn' and decided_by = 'e1280000-0000-4000-8000-0000000000b1'
         from public.book_reviews where book_id = 'e1281000-0000-4000-8000-0000000000b1'),
  'part3: the service role withdraws the Librum book''s review');
select pg_temp.assert(
  pg_temp.svc($q$select public.withdraw_book_review_for('e1281000-0000-4000-8000-0000000000b1', 'e1280000-0000-4000-8000-0000000000b1')::text$q$)
    like '%not waiting for review%',
  'part3: withdrawing twice is refused');
select pg_temp.assert(
  pg_temp.value_as('service_role', 'e1280000-0000-4000-8000-00000000000a',
    $q$select public.book_review_state_for('e1281000-0000-4000-8000-0000000000a1', 'e1280000-0000-4000-8000-00000000000a')->>'pending'$q$)
    = 'false',
  'part3: (control) the rule also passes when the author is the signed-in caller');

-- ============================================================
-- Part 4: today's three functions, for authors.
-- ============================================================
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-00000000000a',
    $q$select public.book_review_state('e1281000-0000-4000-8000-0000000000a1')->>'pending'$q$) = 'false',
  'part4: the author reads their own book');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-00000000000a',
    $q$select public.book_review_state('e1281000-0000-4000-8000-0000000000b2')::text$q$) like '%no book found for this id%',
  'part4: an author cannot read the Librum account''s book');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-0000000000f0',
    $q$select public.request_book_review('e1281000-0000-4000-8000-0000000000b2')::text$q$) like '%no book found for this id%',
  'part4: staff signed in cannot send the Librum account''s book through the author function');
select pg_temp.assert(
  pg_temp.value_as('anon', null, $q$select public.request_book_review('e1281000-0000-4000-8000-0000000000a1')::text$q$) like '42501:%',
  'part4: anon cannot call it');
select pg_temp.keep(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-00000000000a',
    $q$select (public.request_book_review('e1281000-0000-4000-8000-0000000000a1') is not null)::text$q$));
select pg_temp.assert(
  pg_temp.got() = 'true'
  and (select status = 'pending' from public.book_reviews where book_id = 'e1281000-0000-4000-8000-0000000000a1'),
  'part4: the author sends their own book');
select pg_temp.keep(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-00000000000a',
    $q$select public.withdraw_book_review('e1281000-0000-4000-8000-0000000000a1')::text$q$));
select pg_temp.assert(
  pg_temp.got() is not distinct from ''
  and (select status = 'withdrawn' and decided_by = 'e1280000-0000-4000-8000-00000000000a'
         from public.book_reviews where book_id = 'e1281000-0000-4000-8000-0000000000a1'),
  'part4: the author withdraws it');

-- ============================================================
-- Part 5: the audit rows.
-- ============================================================
select pg_temp.keep(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f1', 'librum.book_created',
                 'e1281000-0000-4000-8000-0000000000b1', '{"title":"P128"}')::text$q$));
select pg_temp.assert(
  pg_temp.got() is not distinct from ''
  and (select count(*) = 1 from public.admin_audit_log
        where actor_id = 'e1280000-0000-4000-8000-0000000000f1' and action = 'librum.book_created'
          and target_type = 'books' and target_id = 'e1281000-0000-4000-8000-0000000000b1'
          and metadata = '{"title":"P128"}'::jsonb),
  'part5: an Admin''s change is recorded against the book');
select pg_temp.keep(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f0', 'librum.author_name_added',
                 'e1281000-0000-4000-8000-0000000000b1', null)::text$q$));
select pg_temp.assert(
  pg_temp.got() is not distinct from ''
  and (select count(*) = 1 from public.admin_audit_log
        where actor_id = 'e1280000-0000-4000-8000-0000000000f0' and action = 'librum.author_name_added'
          and target_type = 'pen_names' and metadata = '{}'::jsonb),
  'part5: an author-name change is recorded against the pen name, empty metadata for null');
select pg_temp.keep(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f1', 'librum.series_created',
                 'e1281000-0000-4000-8000-0000000000b1', '{}')::text$q$));
select pg_temp.assert(
  pg_temp.got() is not distinct from ''
  and (select count(*) = 1 from public.admin_audit_log
        where actor_id = 'e1280000-0000-4000-8000-0000000000f1' and action = 'librum.series_created'
          and target_type = 'series'),
  'part5: a new series is recorded against the series');
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f3', 'librum.book_created',
                 'e1281000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '%not authorized%',
  'part5: a moderator is refused');
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-00000000000a', 'librum.book_created',
                 'e1281000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '%not authorized%',
  'part5: a non-staff account is refused');
select pg_temp.assert(
  pg_temp.svc($q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f0', 'book.review_approved',
                 'e1281000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '%invalid action%',
  'part5: an action outside the list is refused');
select pg_temp.assert(
  pg_temp.value_as('authenticated', 'e1280000-0000-4000-8000-0000000000f0',
    $q$select public.record_librum_staff_action('e1280000-0000-4000-8000-0000000000f0', 'librum.book_created',
       'e1281000-0000-4000-8000-0000000000b1', '{}')::text$q$) like '42501:%',
  'part5: authenticated cannot write audit rows');

select pg_temp.assert((select n >= 40 from pg_temp.assertions_run), 'all assertions ran');

do $$ begin raise notice 'PASS: % assertions', (select n from pg_temp.assertions_run); end $$;

rollback;
