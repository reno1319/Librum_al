-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for PUB build 2
-- (supabase/migrations/20261205100000_librum_authors.sql, Renato
-- 2026-12-05, pf1-pf4, b2q1 a, b2q2 a, pb2 a).
--
-- * part1 shapes and grants: four tables service_role SELECT only, RLS
--   on; every function definer, empty search_path; helpers callable by
--   nobody, the rest by service_role only.
-- * part2 adding and saving: Owner (with share) and Admin (without);
--   Admin giving a share is LBA02; moderator refused; email taken LBA01
--   (any case); audit rows with the staff member.
-- * part3 the share: Owner only (LBA02 for Admin); history kept.
-- * part4 author names: only the Librum account's own names; one author
--   per name (LBA03); take off; remove refused with names (LBA04).
-- * part5 links: 64-hex code, hash only stored, newest link only, 30
--   days, expired/replaced/made-up codes open nothing; the request page
--   is silent for unknown emails and after 3 an hour.
-- * part6 sales: per book and currency, share of the sale's own day,
--   free, refunded, lost-disputed and unknown-currency copies, other
--   names and other accounts left out.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/130_librum_authors.test.sql
--
-- Against the BASE schema (staging 30f37b2) it fails at part1 (no
-- librum_authors): the negative control. Everything runs inside one
-- transaction and is rolled back.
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

-- Runs p_sql as the service role; returns its one value, or
-- 'SQLSTATE:message' when it raised.
create function pg_temp.svc(p_sql text) returns text
  language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_out text;
begin
  set local role service_role;
  begin
    execute p_sql into v_out;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    v_out := v_state || ':' || v_msg;
  end;
  reset role;
  return v_out;
end;
$$;

-- Accounts: author A, the Librum account L, owner O, admin D, moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1300000-0000-4000-8000-00000000000a', 'p130-a@test', now(), '{"display_name":"P130 Author A"}'),
  ('e1300000-0000-4000-8000-0000000000b1', 'p130-l@test', now(), '{"display_name":"P130 L"}'),
  ('e1300000-0000-4000-8000-0000000000f0', 'p130-o@test', now(), '{"display_name":"P130 Owner"}'),
  ('e1300000-0000-4000-8000-0000000000f1', 'p130-d@test', now(), '{"display_name":"P130 Admin"}'),
  ('e1300000-0000-4000-8000-0000000000f3', 'p130-m@test', now(), '{"display_name":"P130 Mod"}');

update public.profiles set role = 'author', public_author_name = 'P130 Author A'
 where id = 'e1300000-0000-4000-8000-00000000000a';

insert into public.staff_members (user_id, role) values
  ('e1300000-0000-4000-8000-0000000000f0', 'owner'),
  ('e1300000-0000-4000-8000-0000000000f1', 'admin'),
  ('e1300000-0000-4000-8000-0000000000f3', 'moderator');

select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1300000-0000-4000-8000-0000000000b1', 'e1300000-0000-4000-8000-0000000000f0')$q$) = 'created',
  'setup: the Librum account is made');

-- Librum author names N1, N2, N3, and author A's own name NA.
insert into public.pen_names (id, author_id, name) values
  ('e1302000-0000-4000-8000-000000000001', 'e1300000-0000-4000-8000-0000000000b1', 'P130 Name One'),
  ('e1302000-0000-4000-8000-000000000002', 'e1300000-0000-4000-8000-0000000000b1', 'P130 Name Two'),
  ('e1302000-0000-4000-8000-000000000003', 'e1300000-0000-4000-8000-0000000000b1', 'P130 Name Three'),
  ('e1302000-0000-4000-8000-0000000000aa', 'e1300000-0000-4000-8000-00000000000a', 'P130 Name A');

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_name text;
begin
  foreach v_name in array array['librum_authors', 'librum_author_names', 'librum_author_shares', 'librum_author_links'] loop
    perform pg_temp.assert(
      has_table_privilege('service_role', 'public.' || v_name, 'SELECT')
      and not has_table_privilege('service_role', 'public.' || v_name, 'INSERT')
      and not has_table_privilege('service_role', 'public.' || v_name, 'UPDATE')
      and not has_table_privilege('service_role', 'public.' || v_name, 'DELETE')
      and not has_table_privilege('authenticated', 'public.' || v_name, 'SELECT')
      and not has_table_privilege('anon', 'public.' || v_name, 'SELECT')
      and (select relrowsecurity from pg_catalog.pg_class where oid = ('public.' || v_name)::regclass),
      format('part1: %s is service_role SELECT only, RLS on', v_name));
  end loop;

  foreach v_name in array array[
    'public.librum_author_add(uuid,text,text,integer)',
    'public.librum_author_save(uuid,uuid,text,text)',
    'public.librum_author_set_share(uuid,uuid,integer)',
    'public.librum_author_name_link(uuid,uuid,uuid)',
    'public.librum_author_name_unlink(uuid,uuid,uuid)',
    'public.librum_author_remove(uuid,uuid)',
    'public.librum_author_new_link(uuid,uuid)',
    'public.librum_author_request_link(text)',
    'public.librum_author_link_open(text)',
    'public.librum_author_sales(uuid)'] loop
    perform pg_temp.assert(
      has_function_privilege('service_role', v_name, 'EXECUTE')
      and not has_function_privilege('authenticated', v_name, 'EXECUTE')
      and not has_function_privilege('anon', v_name, 'EXECUTE')
      and not has_function_privilege('public', v_name, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_name::regprocedure),
      format('part1: %s is definer, empty search_path, service_role only', v_name));
  end loop;

  foreach v_name in array array[
    'public.librum_author_assert_staff(uuid,boolean)',
    'public.librum_author_audit(uuid,text,uuid,jsonb)',
    'public.librum_author_issue_link(uuid,uuid)'] loop
    perform pg_temp.assert(
      not has_function_privilege('service_role', v_name, 'EXECUTE')
      and not has_function_privilege('authenticated', v_name, 'EXECUTE')
      and not has_function_privilege('anon', v_name, 'EXECUTE')
      and not has_function_privilege('public', v_name, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_name::regprocedure),
      format('part1: helper %s is definer, empty search_path, callable by nobody', v_name));
  end loop;
end;
$$;

-- ============================================================
-- Part 2: adding and saving.
-- ============================================================
create table pg_temp.ids (k text primary key, id uuid);

do $$
declare
  v_out text;
begin
  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-0000000000f0', ' P130 Writer X ', 'X@Example.Test', 3500)::text$q$);
  perform pg_temp.assert(v_out ~ '^[0-9a-f-]{36}$', 'part2: Owner adds an author with a share: ' || v_out);
  insert into pg_temp.ids values ('x', v_out::uuid);
  perform pg_temp.assert(
    (select name = 'P130 Writer X' and email = 'x@example.test' and created_by = 'e1300000-0000-4000-8000-0000000000f0'
       from public.librum_authors where id = v_out::uuid),
    'part2: name trimmed, email lowercased, created_by the Owner');
  perform pg_temp.assert(
    (select count(*) = 1 and min(share_bps) = 3500 from public.librum_author_shares where librum_author_id = v_out::uuid),
    'part2: the share row is made');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_author_added'
             and actor_id = 'e1300000-0000-4000-8000-0000000000f0' and target_type = 'librum_authors'
             and target_id = v_out::uuid and metadata ->> 'share_bps' = '3500'),
    'part2: audit row with the Owner');

  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-0000000000f1', 'P130 Writer Y', 'y@example.test', null)::text$q$);
  perform pg_temp.assert(v_out ~ '^[0-9a-f-]{36}$', 'part2: Admin adds an author without a share: ' || v_out);
  insert into pg_temp.ids values ('y', v_out::uuid);
  perform pg_temp.assert(not exists (select 1 from public.librum_author_shares where librum_author_id = v_out::uuid),
    'part2: no share for the Admin-added author');

  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-0000000000f1', 'P130 Z', 'z@example.test', 4000)::text$q$);
  perform pg_temp.assert(v_out like '%LBA02%', 'part2: Admin giving a share is LBA02: ' || v_out);
  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-0000000000f3', 'P130 Z', 'z@example.test', null)::text$q$);
  perform pg_temp.assert(v_out like '%not authorized%', 'part2: moderator refused: ' || v_out);
  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-00000000000a', 'P130 Z', 'z@example.test', null)::text$q$);
  perform pg_temp.assert(v_out like '%not authorized%', 'part2: non-staff refused: ' || v_out);
  v_out := pg_temp.svc($q$select public.librum_author_add('e1300000-0000-4000-8000-0000000000f0', 'P130 Z', ' x@EXAMPLE.test', null)::text$q$);
  perform pg_temp.assert(v_out like '%LBA01%', 'part2: email taken in any case is LBA01: ' || v_out);
  perform pg_temp.assert(not exists (select 1 from public.librum_authors where name = 'P130 Z'), 'part2: no refused author was made');

  v_out := pg_temp.svc(format($q$select public.librum_author_save('e1300000-0000-4000-8000-0000000000f1', %L, 'P130 Writer Y2', 'Y2@example.test')::text$q$,
    (select id from pg_temp.ids where k = 'y')));
  perform pg_temp.assert(v_out = '', 'part2: Admin saves name and email: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert((select email = 'y2@example.test' and name = 'P130 Writer Y2' from public.librum_authors where id = (select id from pg_temp.ids where k = 'y')),
    'part2: saved');
  v_out := pg_temp.svc(format($q$select public.librum_author_save('e1300000-0000-4000-8000-0000000000f1', %L, 'P130 Writer Y2', 'x@example.test')::text$q$,
    (select id from pg_temp.ids where k = 'y')));
  perform pg_temp.assert(v_out like '%LBA01%', 'part2: saving another author''s email is LBA01: ' || v_out);
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_author_saved'
             and actor_id = 'e1300000-0000-4000-8000-0000000000f1' and target_id = (select id from pg_temp.ids where k = 'y')),
    'part2: save audit row with the Admin');
end;
$$;

-- ============================================================
-- Part 3: the share.
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_out text;
begin
  v_out := pg_temp.svc(format($q$select public.librum_author_set_share('e1300000-0000-4000-8000-0000000000f1', %L, 5000)::text$q$, v_x));
  perform pg_temp.assert(v_out like '%LBA02%', 'part3: Admin changing a share is LBA02: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_set_share('e1300000-0000-4000-8000-0000000000f3', %L, 5000)::text$q$, v_x));
  perform pg_temp.assert(v_out like '%not authorized%', 'part3: moderator refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_set_share('e1300000-0000-4000-8000-0000000000f0', %L, 10001)::text$q$, v_x));
  perform pg_temp.assert(v_out like '23514:%', 'part3: above 100%% refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_set_share('e1300000-0000-4000-8000-0000000000f0', %L, 4000)::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part3: Owner sets 40%%: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(
    (select array_agg(share_bps order by effective_from) = array[3500, 4000] from public.librum_author_shares where librum_author_id = v_x),
    'part3: history kept, newest last');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_share_set'
             and actor_id = 'e1300000-0000-4000-8000-0000000000f0' and target_id = v_x and metadata ->> 'share_bps' = '4000'),
    'part3: audit row');
end;
$$;

-- ============================================================
-- Part 4: author names.
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_default uuid := (select id from public.pen_names where author_id = 'e1300000-0000-4000-8000-0000000000b1' and is_default);
  v_out text;
begin
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-000000000001')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part4: Admin gives N1 to X: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-000000000001')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part4: giving it again is a no-op: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-000000000001')::text$q$, v_y));
  perform pg_temp.assert(v_out like '%LBA03%', 'part4: N1 can''t also go to Y: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-0000000000aa')::text$q$, v_y));
  perform pg_temp.assert(v_out like '%not a Librum author name%', 'part4: another account''s name refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f1', %L, %L)::text$q$, v_y, v_default));
  perform pg_temp.assert(v_out like '%not a Librum author name%', 'part4: the "Librum" name refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f3', %L, 'e1302000-0000-4000-8000-000000000002')::text$q$, v_y));
  perform pg_temp.assert(v_out like '%not authorized%', 'part4: moderator refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f0', %L, 'e1302000-0000-4000-8000-000000000002')::text$q$, v_y));
  perform pg_temp.assert(v_out = '', 'part4: N2 to Y: ' || coalesce(v_out, 'null'));

  v_out := pg_temp.svc(format($q$select public.librum_author_remove('e1300000-0000-4000-8000-0000000000f1', %L)::text$q$, v_y));
  perform pg_temp.assert(v_out like '%LBA04%', 'part4: an author with names can''t be removed: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_unlink('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-000000000001')::text$q$, v_y));
  perform pg_temp.assert(v_out like '%not on this author%', 'part4: taking off another author''s name refused: ' || v_out);
  v_out := pg_temp.svc(format($q$select public.librum_author_name_unlink('e1300000-0000-4000-8000-0000000000f1', %L, 'e1302000-0000-4000-8000-000000000002')::text$q$, v_y));
  perform pg_temp.assert(v_out = '', 'part4: N2 taken off Y: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select public.librum_author_remove('e1300000-0000-4000-8000-0000000000f1', %L)::text$q$, v_y));
  perform pg_temp.assert(v_out = '', 'part4: Y removed: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(not exists (select 1 from public.librum_authors where id = v_y), 'part4: Y is gone');
  perform pg_temp.assert(
    (select count(*) from public.admin_audit_log where target_type = 'librum_authors' and action in
       ('librum.contract_name_linked', 'librum.contract_name_unlinked', 'librum.contract_author_removed')) = 4,
    'part4: link x2, unlink and remove are audited (the no-op is not)');
end;
$$;

-- ============================================================
-- Part 5: links.
-- ============================================================
create table pg_temp.codes (k text primary key, code text);

do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_row record;
  v_out text;
begin
  set local role service_role;
  select * into v_row from public.librum_author_new_link('e1300000-0000-4000-8000-0000000000f1', v_x);
  reset role;
  perform pg_temp.assert(v_row.code ~ '^[0-9a-f]{64}$' and v_row.email = 'x@example.test' and v_row.name = 'P130 Writer X'
    and v_row.expires_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 minute',
    'part5: staff link: code, email, name, 30 days');
  insert into pg_temp.codes values ('first', v_row.code);
  -- The app settles each link after its email (20261205120000, fx5 a).
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_row.code));
  perform pg_temp.assert(
    not exists (select 1 from public.librum_author_links where token_hash = v_row.code)
    and exists (select 1 from public.librum_author_links where token_hash = encode(sha256(convert_to(v_row.code, 'UTF8')), 'hex')
                  and sent_by = 'e1300000-0000-4000-8000-0000000000f1'),
    'part5: only the hash is stored, with who sent it');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_link_sent'
             and actor_id = 'e1300000-0000-4000-8000-0000000000f1' and target_id = v_x),
    'part5: Send link is audited');

  v_out := pg_temp.svc(format($q$select name || '|' || share_bps from public.librum_author_link_open(%L)$q$, v_row.code));
  perform pg_temp.assert(v_out = 'P130 Writer X|4000', 'part5: the link opens X with the share in force: ' || coalesce(v_out, 'null'));

  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_new_link('e1300000-0000-4000-8000-0000000000f3', (select id from public.librum_authors limit 1))$q$);
  perform pg_temp.assert(v_out like '%not authorized%', 'part5: moderator can''t send a link: ' || v_out);

  -- The author asks (any case, spaces): a new link, the staff one stops.
  set local role service_role;
  select * into v_row from public.librum_author_request_link('  X@example.TEST ');
  reset role;
  perform pg_temp.assert(v_row.code ~ '^[0-9a-f]{64}$' and v_row.email = 'x@example.test', 'part5: the author gets a new link');
  insert into pg_temp.codes values ('second', v_row.code);
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_row.code));
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, (select code from pg_temp.codes where k = 'first')));
  perform pg_temp.assert(v_out = '0', 'part5: the older link no longer opens');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_row.code));
  perform pg_temp.assert(v_out = '1', 'part5: the newest link opens');

  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link('nobody@example.test')$q$);
  perform pg_temp.assert(v_out = '0', 'part5: an unknown email gets no row and no error');
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link(null)$q$);
  perform pg_temp.assert(v_out = '0', 'part5: no email: no row');
  v_out := pg_temp.svc($q$select code from public.librum_author_request_link('x@example.test')$q$);
  perform pg_temp.assert(v_out ~ '^[0-9a-f]{64}$', 'part5: second request in the hour');
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_out));
  v_out := pg_temp.svc($q$select code from public.librum_author_request_link('x@example.test')$q$);
  perform pg_temp.assert(v_out ~ '^[0-9a-f]{64}$', 'part5: third request in the hour');
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_out));
  insert into pg_temp.codes values ('third', v_out);
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link('x@example.test')$q$);
  perform pg_temp.assert(v_out = '0', 'part5: the fourth in the hour gets nothing, silently');
  perform pg_temp.assert(
    (select count(*) = 1 from public.librum_author_links where librum_author_id = v_x and revoked_at is null),
    'part5: exactly one link of X works');

  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_link_open(repeat('a', 64))$q$);
  perform pg_temp.assert(v_out = '0', 'part5: a made-up code opens nothing');
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_link_open('not-a-code')$q$);
  perform pg_temp.assert(v_out = '0', 'part5: a malformed code opens nothing');
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_link_open(null)$q$);
  perform pg_temp.assert(v_out = '0', 'part5: no code opens nothing');

  -- Expired (audit L1): the one working link, not revoked, opens until
  -- its time is up, then nothing.
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, (select code from pg_temp.codes where k = 'third')));
  perform pg_temp.assert(v_out = '1', 'part5: the working link opens before it expires');
  update public.librum_author_links set expires_at = now() - interval '1 minute'
   where token_hash = encode(sha256(convert_to((select code from pg_temp.codes where k = 'third'), 'UTF8')), 'hex');
  perform pg_temp.assert(
    (select revoked_at is null from public.librum_author_links
      where token_hash = encode(sha256(convert_to((select code from pg_temp.codes where k = 'third'), 'UTF8')), 'hex')),
    'part5: the expired link is not revoked, so only the expiry stops it');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, (select code from pg_temp.codes where k = 'third')));
  perform pg_temp.assert(v_out = '0', 'part5: an expired link opens nothing');
end;
$$;

-- ============================================================
-- Part 6: sales.
-- ============================================================
-- Books: L1 + L2 under N1 (X), L3 under N3 (nobody), A1 the author A's.
insert into public.books (id, author_id, pen_name_id, title, status, price_all, published_at) values
  ('e1301000-0000-4000-8000-000000000001', 'e1300000-0000-4000-8000-0000000000b1', 'e1302000-0000-4000-8000-000000000001', 'P130 L1', 'published', 499, now() - interval '60 days'),
  ('e1301000-0000-4000-8000-000000000002', 'e1300000-0000-4000-8000-0000000000b1', 'e1302000-0000-4000-8000-000000000001', 'P130 L2', 'published', 0, now() - interval '60 days'),
  ('e1301000-0000-4000-8000-000000000003', 'e1300000-0000-4000-8000-0000000000b1', 'e1302000-0000-4000-8000-000000000003', 'P130 L3', 'published', 499, now() - interval '60 days'),
  ('e1301000-0000-4000-8000-0000000000a1', 'e1300000-0000-4000-8000-00000000000a', 'e1302000-0000-4000-8000-0000000000aa', 'P130 A1', 'published', 499, now() - interval '60 days');

-- X's shares: 35% from 20 days ago (as added), 40% from 5 days ago.
update public.librum_author_shares set effective_from = now() - interval '20 days'
 where librum_author_id = (select id from pg_temp.ids where k = 'x') and share_bps = 3500;
update public.librum_author_shares set effective_from = now() - interval '5 days'
 where librum_author_id = (select id from pg_temp.ids where k = 'x') and share_bps = 4000;

insert into public.payments (provider, provider_payment_id, amount_minor, currency, status, paid_at, regime) values
  ('pok', 'p130_pi_1', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_2', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_3', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_4', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_5', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_6', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1'),
  ('pok', 'p130_pi_7', 49900, 'ALL', 'succeeded', now(), 'librum_ledger_v1');

insert into public.payment_disputes (stripe_dispute_id, stripe_payment_intent_id, status, reason, amount_cents) values
  ('p130_dp_lost', 'p130_pi_4', 'lost', 'fraudulent', 49900),
  ('p130_dp_won', 'p130_pi_6', 'won', 'fraudulent', 49900);

insert into public.purchases (book_id, reader_id, amount_cents, stripe_payment_intent_id, created_at, refunded_at, regime) values
  -- L1: before any share (30 days ago, share 0), at 35% (10 days ago), at 40% (1 day ago)
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_1', now() - interval '30 days', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_2', now() - interval '10 days', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_3', now() - interval '1 day', null, 'librum_ledger_v1'),
  -- L1: lost dispute (out), won dispute (in, at 40%), refunded (out), unknown currency (sold, no money)
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_4', now() - interval '1 day', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_6', now() - interval '1 day', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_5', now() - interval '1 day', now(), 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000001', null, 49900, 'p130_pi_unknown', now() - interval '1 day', null, 'librum_ledger_v1'),
  -- L2: two free copies
  ('e1301000-0000-4000-8000-000000000002', null, 0, null, now() - interval '2 days', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-000000000002', null, 0, null, now() - interval '3 days', null, 'librum_ledger_v1'),
  -- L3 (nobody's name) and A1 (another account): never X's
  ('e1301000-0000-4000-8000-000000000003', null, 49900, 'p130_pi_7', now() - interval '1 day', null, 'librum_ledger_v1'),
  ('e1301000-0000-4000-8000-0000000000a1', null, 49900, 'p130_pi_7', now() - interval '1 day', null, 'librum_ledger_v1');

do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_out text;
begin
  v_out := pg_temp.svc(format($q$
    select string_agg(concat_ws('|', title, coalesce(currency, '-'), copies_sold, free_copies, sales_minor, share_minor), ';' order by title, currency nulls first)
      from public.librum_author_sales(%L)$q$, v_x));
  -- L1 ALL: 4 copies (30d share 0, 10d 35%, 1d 40%, won dispute 40%)
  --   money 4 x 49900 = 199600; share 0 + 17465 + 19960 + 19960 = 57385
  -- L1 unknown currency: 1 sold, no money. L2: 2 free.
  perform pg_temp.assert(
    v_out = 'P130 L1|-|1|0|0|0;P130 L1|ALL|4|0|199600|57385;P130 L2|-|0|2|0|0',
    'part6: X''s sales: ' || coalesce(v_out, 'null'));

  -- Moving N1 off X keeps its stamped sales with X (20261205120000,
  -- fx1 a); N3 given to X brings L3's unstamped sale, at X's share on
  -- its day (fx2 b).
  perform pg_temp.svc(format($q$select public.librum_author_name_unlink('e1300000-0000-4000-8000-0000000000f0', %L, 'e1302000-0000-4000-8000-000000000001')::text$q$, v_x));
  perform pg_temp.svc(format($q$select public.librum_author_name_link('e1300000-0000-4000-8000-0000000000f0', %L, 'e1302000-0000-4000-8000-000000000003')::text$q$, v_x));
  v_out := pg_temp.svc(format($q$
    select string_agg(concat_ws('|', title, coalesce(currency, '-'), copies_sold, free_copies, sales_minor, share_minor), ';' order by title, currency nulls first)
      from public.librum_author_sales(%L)$q$, v_x));
  perform pg_temp.assert(v_out = 'P130 L1|-|1|0|0|0;P130 L1|ALL|4|0|199600|57385;P130 L2|-|0|2|0|0;P130 L3|ALL|1|0|49900|19960',
    'part6: stamped sales stay, the unstamped L3 sale joins: ' || coalesce(v_out, 'null'));

  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_sales('e1309999-0000-4000-8000-000000000000')$q$);
  perform pg_temp.assert(v_out = '0', 'part6: an unknown author has no rows');
end;
$$;

select pg_temp.assert((select n from pg_temp.assertions_run) >= 60, 'all assertions ran');
select 'PASS: 130_librum_authors (' || n || ' assertions)' from pg_temp.assertions_run;

rollback;
