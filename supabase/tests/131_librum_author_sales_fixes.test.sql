-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for the PUB build 2 fixes
-- (supabase/migrations/20261205120000_librum_author_sales_fixes.sql,
-- Renato 2026-12-05 fx1 a, fx2 b, fx3 a, fx4 a, fx5 a; audit
-- AUDIT-PUBBUILD2-r1 M-1, L4, L5, L6).
--
-- * part1 shapes and grants: the stamps table service_role SELECT only,
--   RLS on; settle service_role only; helpers callable by nobody; the
--   trigger is on purchases.
-- * part2 stamps (fx1 a): a sale is stamped with the name's author and
--   the share of its moment; moving a name, taking it off, changing a
--   book's name or a later share never moves or re-prices a stamped
--   sale; a rewritten row (bought again) is a new sale, a refund is not.
-- * part3 unstamped sales (fx2 b): join the next author the name is
--   given to, at that author's share on each sale's day; never move
--   after.
-- * part4 an author with sales can't be removed (LBA05).
-- * part5 a new email turns off older links (fx4 a).
-- * part6 links settle after the email (fx5 a).
-- * part7 at most 20 request-page links in 24 hours (fx3 a); staff are
--   not capped.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/131_librum_author_sales_fixes.test.sql
--
-- Against the BASE schema (staging 729e0695) it fails at part1 (no
-- librum_author_sale_credits): the negative control. Everything runs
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

-- Accounts: author A, the Librum account L, owner O, admin D, reader R.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1310000-0000-4000-8000-00000000000a', 'p131-a@test', now(), '{"display_name":"P131 Author A"}'),
  ('e1310000-0000-4000-8000-0000000000b1', 'p131-l@test', now(), '{"display_name":"P131 L"}'),
  ('e1310000-0000-4000-8000-0000000000f0', 'p131-o@test', now(), '{"display_name":"P131 Owner"}'),
  ('e1310000-0000-4000-8000-0000000000f1', 'p131-d@test', now(), '{"display_name":"P131 Admin"}'),
  ('e1310000-0000-4000-8000-0000000000c1', 'p131-r@test', now(), '{"display_name":"P131 Reader"}');

update public.profiles set role = 'author', public_author_name = 'P131 Author A'
 where id = 'e1310000-0000-4000-8000-00000000000a';

insert into public.staff_members (user_id, role) values
  ('e1310000-0000-4000-8000-0000000000f0', 'owner'),
  ('e1310000-0000-4000-8000-0000000000f1', 'admin');

select pg_temp.assert(
  pg_temp.svc($q$select public.create_librum_publisher_account('e1310000-0000-4000-8000-0000000000b1', 'e1310000-0000-4000-8000-0000000000f0')$q$) = 'created',
  'setup: the Librum account is made');

-- Librum names N1, N2, N3; author A's own name NA.
insert into public.pen_names (id, author_id, name) values
  ('e1312000-0000-4000-8000-000000000001', 'e1310000-0000-4000-8000-0000000000b1', 'P131 Name One'),
  ('e1312000-0000-4000-8000-000000000002', 'e1310000-0000-4000-8000-0000000000b1', 'P131 Name Two'),
  ('e1312000-0000-4000-8000-000000000003', 'e1310000-0000-4000-8000-0000000000b1', 'P131 Name Three'),
  ('e1312000-0000-4000-8000-0000000000aa', 'e1310000-0000-4000-8000-00000000000a', 'P131 Name A');

-- Books: B1, B2 under N1; B3 under N3; BA author A's own.
insert into public.books (id, author_id, pen_name_id, title, status, price_all, published_at) values
  ('e1311000-0000-4000-8000-000000000001', 'e1310000-0000-4000-8000-0000000000b1', 'e1312000-0000-4000-8000-000000000001', 'P131 B1', 'published', 499, now() - interval '90 days'),
  ('e1311000-0000-4000-8000-000000000002', 'e1310000-0000-4000-8000-0000000000b1', 'e1312000-0000-4000-8000-000000000001', 'P131 B2', 'published', 499, now() - interval '90 days'),
  ('e1311000-0000-4000-8000-000000000003', 'e1310000-0000-4000-8000-0000000000b1', 'e1312000-0000-4000-8000-000000000003', 'P131 B3', 'published', 499, now() - interval '90 days'),
  ('e1311000-0000-4000-8000-0000000000a1', 'e1310000-0000-4000-8000-00000000000a', 'e1312000-0000-4000-8000-0000000000aa', 'P131 BA', 'published', 499, now() - interval '90 days');

create table pg_temp.ids (k text primary key, id uuid);

-- Authors X (share 30% from 60 days ago, 50% from 10 days ago) and Y
-- (share 20% from 60 days ago).
do $$
declare
  v_x uuid;
  v_y uuid;
begin
  v_x := pg_temp.svc($q$select public.librum_author_add('e1310000-0000-4000-8000-0000000000f0', 'P131 X', 'x131@example.test', 3000)::text$q$)::uuid;
  v_y := pg_temp.svc($q$select public.librum_author_add('e1310000-0000-4000-8000-0000000000f0', 'P131 Y', 'y131@example.test', 2000)::text$q$)::uuid;
  insert into pg_temp.ids values ('x', v_x), ('y', v_y);
  update public.librum_author_shares set effective_from = now() - interval '60 days' where librum_author_id in (v_x, v_y);
  insert into public.librum_author_shares (librum_author_id, share_bps, effective_from) values (v_x, 5000, now() - interval '10 days');
end;
$$;

-- Inserts one purchase (reader null unless given) and returns its id.
create function pg_temp.sell(p_book uuid, p_amount integer, p_at timestamptz, p_reader uuid default null) returns uuid
  language sql as $$
  insert into public.purchases (book_id, reader_id, amount_cents, created_at, regime)
  values (p_book, p_reader, p_amount, p_at, 'librum_ledger_v1')
  returning id;
$$;

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_name text;
begin
  perform pg_temp.assert(
    has_table_privilege('service_role', 'public.librum_author_sale_credits', 'SELECT')
    and not has_table_privilege('service_role', 'public.librum_author_sale_credits', 'INSERT')
    and not has_table_privilege('service_role', 'public.librum_author_sale_credits', 'UPDATE')
    and not has_table_privilege('service_role', 'public.librum_author_sale_credits', 'DELETE')
    and not has_table_privilege('authenticated', 'public.librum_author_sale_credits', 'SELECT')
    and not has_table_privilege('anon', 'public.librum_author_sale_credits', 'SELECT')
    and (select relrowsecurity from pg_catalog.pg_class where oid = 'public.librum_author_sale_credits'::regclass),
    'part1: librum_author_sale_credits is service_role SELECT only, RLS on');

  perform pg_temp.assert(
    has_function_privilege('service_role', 'public.librum_author_link_settle(text,boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.librum_author_link_settle(text,boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.librum_author_link_settle(text,boolean)', 'EXECUTE')
    and not has_function_privilege('public', 'public.librum_author_link_settle(text,boolean)', 'EXECUTE')
    and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc
          where oid = 'public.librum_author_link_settle(text,boolean)'::regprocedure),
    'part1: settle is definer, empty search_path, service_role only');

  foreach v_name in array array[
    'public.librum_author_share_at(uuid,timestamptz)',
    'public.librum_author_credit_purchase()'] loop
    perform pg_temp.assert(
      not has_function_privilege('service_role', v_name, 'EXECUTE')
      and not has_function_privilege('authenticated', v_name, 'EXECUTE')
      and not has_function_privilege('anon', v_name, 'EXECUTE')
      and not has_function_privilege('public', v_name, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc where oid = v_name::regprocedure),
      format('part1: helper %s is definer, empty search_path, callable by nobody', v_name));
  end loop;

  perform pg_temp.assert(
    exists (select 1 from pg_catalog.pg_trigger
             where tgname = 'purchases_librum_author_credit' and tgrelid = 'public.purchases'::regclass
               and tgfoid = 'public.librum_author_credit_purchase()'::regprocedure and not tgisinternal),
    'part1: the stamping trigger is on purchases');

  -- The functions changed by the migration keep their grants.
  foreach v_name in array array[
    'public.librum_author_save(uuid,uuid,text,text)',
    'public.librum_author_name_link(uuid,uuid,uuid)',
    'public.librum_author_name_unlink(uuid,uuid,uuid)',
    'public.librum_author_remove(uuid,uuid)',
    'public.librum_author_request_link(text)',
    'public.librum_author_sales(uuid)'] loop
    perform pg_temp.assert(
      has_function_privilege('service_role', v_name, 'EXECUTE')
      and not has_function_privilege('authenticated', v_name, 'EXECUTE')
      and not has_function_privilege('anon', v_name, 'EXECUTE')
      and not has_function_privilege('public', v_name, 'EXECUTE'),
      format('part1: %s still service_role only', v_name));
  end loop;
  perform pg_temp.assert(
    not has_function_privilege('service_role', 'public.librum_author_issue_link(uuid,uuid)', 'EXECUTE'),
    'part1: issue_link still callable by nobody');
end;
$$;

-- ============================================================
-- Part 2: stamps (fx1 a).
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_p uuid;
  v_out text;
begin
  -- N1 to X.
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000001')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part2: N1 given to X: ' || coalesce(v_out, 'null'));

  -- A sale 20 days ago (30%) and one 2 days ago (50%).
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000001', 1000, now() - interval '20 days');
  insert into pg_temp.ids values ('s20', v_p);
  perform pg_temp.assert(
    (select librum_author_id = v_x and share_bps = 3000 and how = 'sale' and sold_at = now() - interval '20 days'
       from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: a sale is stamped with X and the share of its day (30%)');
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000001', 1000, now() - interval '2 days');
  insert into pg_temp.ids values ('s2', v_p);
  perform pg_temp.assert(
    (select librum_author_id = v_x and share_bps = 5000 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: a later sale gets the later share (50%)');

  -- Unlinked name and another account's book: no stamp.
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000003', 1000, now() - interval '30 days');
  insert into pg_temp.ids values ('b3old', v_p);
  perform pg_temp.assert(not exists (select 1 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: a sale under a name nobody has stays unstamped');
  v_p := pg_temp.sell('e1311000-0000-4000-8000-0000000000a1', 1000, now());
  perform pg_temp.assert(not exists (select 1 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: another account''s book is never stamped');

  -- A new share for X does not re-price old sales.
  perform pg_temp.svc(format($q$select public.librum_author_set_share('e1310000-0000-4000-8000-0000000000f0', %L, 9000)::text$q$, v_x));
  perform pg_temp.assert(
    (select array_agg(share_bps order by sold_at) = array[3000, 5000] from public.librum_author_sale_credits
      where purchase_id in ((select id from pg_temp.ids where k = 's20'), (select id from pg_temp.ids where k = 's2'))),
    'part2: a new share does not change stamped sales');

  -- N1 moved from X to Y: old sales stay X's, new ones go to Y.
  v_out := pg_temp.svc(format($q$select public.librum_author_name_unlink('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000001')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part2: N1 taken off X: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000001')::text$q$, v_y));
  perform pg_temp.assert(v_out = '', 'part2: N1 given to Y: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(
    (select count(*) = 2 and bool_and(librum_author_id = v_x) from public.librum_author_sale_credits
      where purchase_id in ((select id from pg_temp.ids where k = 's20'), (select id from pg_temp.ids where k = 's2'))),
    'part2: moving the name leaves its old sales with X');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_name_linked'
             and target_id = v_y and metadata ->> 'earlier_sales_joined' = '0'),
    'part2: no stamped sale joined Y (audit says 0)');
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000002', 1000, now());
  insert into pg_temp.ids values ('y1', v_p);
  perform pg_temp.assert(
    (select librum_author_id = v_y and share_bps = 2000 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: a sale after the move is Y''s, at Y''s share');

  -- B2's name changed to N2 (nobody's): later B2 sales unstamped; earlier stay Y's.
  update public.books set pen_name_id = 'e1312000-0000-4000-8000-000000000002' where id = 'e1311000-0000-4000-8000-000000000002';
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000002', 1000, now());
  insert into pg_temp.ids values ('b2n2', v_p);
  perform pg_temp.assert(not exists (select 1 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: after the book''s name changes to a free name, its sale is unstamped');
  perform pg_temp.assert(
    (select librum_author_id = v_y from public.librum_author_sale_credits where purchase_id = (select id from pg_temp.ids where k = 'y1')),
    'part2: changing the book''s name leaves its earlier sale with Y');

  -- Sales page: X keeps B1's two sales, Y has B2's one.
  v_out := pg_temp.svc(format($q$select string_agg(concat_ws('|', title, copies_sold), ';' order by title) from public.librum_author_sales(%L)$q$, v_x));
  perform pg_temp.assert(v_out = 'P131 B1|2', 'part2: X''s sales page keeps B1 after the move: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select string_agg(concat_ws('|', title, copies_sold), ';' order by title) from public.librum_author_sales(%L)$q$, v_y));
  perform pg_temp.assert(v_out = 'P131 B2|1', 'part2: Y''s sales page: ' || coalesce(v_out, 'null'));
end;
$$;

-- Rewritten rows: a reader's copy refunded (not a new sale), bought
-- again (a new sale, stamped again at that moment).
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_p uuid;
  v_before record;
begin
  -- B1 is under N1 = Y now. Reader R bought it 5 days ago (stamped Y 20%).
  v_p := pg_temp.sell('e1311000-0000-4000-8000-000000000001', 1000, now() - interval '5 days', 'e1310000-0000-4000-8000-0000000000c1');
  insert into pg_temp.ids values ('r1', v_p);
  select * into v_before from public.librum_author_sale_credits where purchase_id = v_p;
  perform pg_temp.assert(v_before.librum_author_id = v_y and v_before.share_bps = 2000, 'part2: R''s copy stamped Y');

  -- Audit r1 L-a: change what a new stamp would read first (Y's share
  -- today is 22%), so a re-stamp would show: a refund and an unrelated
  -- column must leave the 5-day-old stamp exactly as it was.
  insert into public.librum_author_shares (librum_author_id, share_bps, effective_from) values (v_y, 2200, now() - interval '2 seconds');
  update public.purchases set refunded_at = now() where id = v_p;
  update public.purchases set payment_id = null where id = v_p;
  perform pg_temp.assert(
    (select librum_author_id = v_y and share_bps = 2000 and sold_at = now() - interval '5 days' and how = 'sale'
       from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: a refund (or another column) does not stamp again');

  -- Un-refunded with nothing else changed: a new sale, stamped at today's 22%.
  update public.purchases set refunded_at = null where id = v_p;
  perform pg_temp.assert(
    (select librum_author_id = v_y and share_bps = 2200 and sold_at = now()
       from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: un-refunded = a new sale, stamped again');
  update public.purchases set refunded_at = now() where id = v_p;

  -- Y's share changes to 25%, then R buys again: same row, new amount.
  insert into public.librum_author_shares (librum_author_id, share_bps, effective_from) values (v_y, 2500, now() - interval '1 second');
  insert into public.purchases (book_id, reader_id, amount_cents, created_at, regime)
  values ('e1311000-0000-4000-8000-000000000001', 'e1310000-0000-4000-8000-0000000000c1', 1200, now(), 'librum_ledger_v1')
  on conflict (book_id, reader_id) do update set amount_cents = excluded.amount_cents, refunded_at = null;
  perform pg_temp.assert(
    (select librum_author_id = v_y and share_bps = 2500 and sold_at = now() and how = 'sale'
       from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: bought again = a new sale, stamped at today''s share');
  perform pg_temp.assert((select count(*) = 1 from public.librum_author_sale_credits where purchase_id = v_p),
    'part2: still one stamp for the row');
end;
$$;

-- ============================================================
-- Part 3: unstamped sales join the next author linked (fx2 b).
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_p uuid := (select id from pg_temp.ids where k = 'b3old');
  v_out text;
begin
  -- B3 (N3) sold 30 days ago, unstamped. N3 given to X: joins X at X's
  -- share on that day (30%; the 90% of today does not apply).
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000003')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part3: N3 given to X: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(
    (select librum_author_id = v_x and share_bps = 3000 and how = 'name_linked' and sold_at = now() - interval '30 days'
       from public.librum_author_sale_credits where purchase_id = v_p),
    'part3: the earlier unstamped sale joins X at the share of its day');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_name_linked'
             and target_id = v_x and metadata ->> 'pen_name_id' = 'e1312000-0000-4000-8000-000000000003'
             and metadata ->> 'earlier_sales_joined' = '1'),
    'part3: audit says 1 earlier sale joined');

  -- Before any share: joins with 0.
  update public.books set pen_name_id = 'e1312000-0000-4000-8000-000000000002' where id = 'e1311000-0000-4000-8000-000000000003';
  -- (B3 now under N2 too; B2's unstamped sale and this new one.)
  perform pg_temp.sell('e1311000-0000-4000-8000-000000000003', 1000, now() - interval '70 days');

  -- N3 moved off X to Y: the joined sale stays X's.
  perform pg_temp.svc(format($q$select public.librum_author_name_unlink('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000003')::text$q$, v_x));
  perform pg_temp.svc(format($q$select public.librum_author_name_link('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000003')::text$q$, v_y));
  perform pg_temp.assert(
    (select librum_author_id = v_x from public.librum_author_sale_credits where purchase_id = v_p),
    'part3: a joined sale never moves after');

  -- N2 given to Y: B2's unstamped sale (today, 25%) and B3's 70-day-old
  -- sale (Y's share then: 0, before any) join Y.
  v_out := pg_temp.svc(format($q$select public.librum_author_name_link('e1310000-0000-4000-8000-0000000000f1', %L, 'e1312000-0000-4000-8000-000000000002')::text$q$, v_y));
  perform pg_temp.assert(v_out = '', 'part3: N2 given to Y: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(
    (select librum_author_id = v_y and share_bps = 2500 from public.librum_author_sale_credits where purchase_id = (select id from pg_temp.ids where k = 'b2n2')),
    'part3: B2''s unstamped sale joins Y at today''s share');
  perform pg_temp.assert(
    (select count(*) = 1 from public.librum_author_sale_credits c join public.purchases p on p.id = c.purchase_id
      where p.book_id = 'e1311000-0000-4000-8000-000000000003' and c.librum_author_id = v_y and c.share_bps = 0
        and c.sold_at = now() - interval '70 days'),
    'part3: a sale from before the author''s first share joins at 0');

  -- No purchase was left unstamped and none stamped twice.
  perform pg_temp.assert(
    (select count(*) = 0 from public.purchases p
       join public.books b on b.id = p.book_id
      where b.author_id = 'e1310000-0000-4000-8000-0000000000b1'
        and not exists (select 1 from public.librum_author_sale_credits c where c.purchase_id = p.id)),
    'part3: every Librum sale under a linked name is stamped');
end;
$$;

-- ============================================================
-- Part 4: an author with sales can't be removed (LBA05).
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_out text;
begin
  perform pg_temp.assert(not exists (select 1 from public.librum_author_names where librum_author_id = v_x), 'part4: X has no names now');
  v_out := pg_temp.svc(format($q$select public.librum_author_remove('e1310000-0000-4000-8000-0000000000f1', %L)::text$q$, v_x));
  perform pg_temp.assert(v_out like '%LBA05%', 'part4: X with sales can''t be removed: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(exists (select 1 from public.librum_authors where id = v_x), 'part4: X is still there');

  v_out := pg_temp.svc($q$select public.librum_author_add('e1310000-0000-4000-8000-0000000000f1', 'P131 Z', 'z131@example.test', null)::text$q$);
  insert into pg_temp.ids values ('z', v_out::uuid);
  v_out := pg_temp.svc(format($q$select public.librum_author_remove('e1310000-0000-4000-8000-0000000000f1', %L)::text$q$, v_out));
  perform pg_temp.assert(v_out = '', 'part4: an author with no names and no sales can be removed: ' || coalesce(v_out, 'null'));
end;
$$;

-- ============================================================
-- Part 5: a new email turns off older links (fx4 a).
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_code text;
  v_out text;
begin
  v_code := pg_temp.svc(format($q$select code from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_x));
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_code));

  -- Same email (other case, spaces): links keep working.
  v_out := pg_temp.svc(format($q$select public.librum_author_save('e1310000-0000-4000-8000-0000000000f1', %L, 'P131 X', ' X131@Example.test ')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part5: saved with the same email: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_code));
  perform pg_temp.assert(v_out = '1', 'part5: same email: the link still opens');

  v_out := pg_temp.svc(format($q$select public.librum_author_save('e1310000-0000-4000-8000-0000000000f1', %L, 'P131 X', 'x131-new@example.test')::text$q$, v_x));
  perform pg_temp.assert(v_out = '', 'part5: saved with a new email: ' || coalesce(v_out, 'null'));
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_code));
  perform pg_temp.assert(v_out = '0', 'part5: new email: the old link no longer opens');
  perform pg_temp.assert(
    exists (select 1 from public.admin_audit_log where action = 'librum.contract_author_saved' and target_id = v_x
             and metadata ->> 'email_changed' = 'true' and metadata ->> 'links_stopped' = '1'),
    'part5: audit says the email changed and 1 link stopped');
end;
$$;

-- ============================================================
-- Part 6: links settle after the email (fx5 a).
-- ============================================================
do $$
declare
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_old text;
  v_new text;
  v_out text;
begin
  v_old := pg_temp.svc(format($q$select code from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_y));
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_old));

  -- A new link that could not be emailed: deleted, the old one works.
  v_new := pg_temp.svc(format($q$select code from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_y));
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_old));
  perform pg_temp.assert(v_out = '1', 'part6: making a new link does not stop the old one');
  v_out := pg_temp.svc(format($q$select public.librum_author_link_settle(%L, false)::text$q$, v_new));
  perform pg_temp.assert(v_out = '', 'part6: settle not sent: ' || coalesce(v_out, 'null'));
  perform pg_temp.assert(
    not exists (select 1 from public.librum_author_links where token_hash = encode(sha256(convert_to(v_new, 'UTF8')), 'hex')),
    'part6: the unsent link is deleted');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_old));
  perform pg_temp.assert(v_out = '1', 'part6: after a failed email the old link still opens');

  -- A new link that was emailed: the old one stops, the new one opens.
  v_new := pg_temp.svc(format($q$select code from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_y));
  perform pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_new));
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_old));
  perform pg_temp.assert(v_out = '0', 'part6: once the new link is emailed the old one stops');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_new));
  perform pg_temp.assert(v_out = '1', 'part6: the emailed link opens');

  -- Settling a stopped, unknown or malformed code does nothing.
  v_out := pg_temp.svc(format($q$select public.librum_author_link_settle(%L, true)::text$q$, v_old));
  perform pg_temp.assert(v_out = '', 'part6: settle on a stopped link: no error');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_link_open(%L)$q$, v_new));
  perform pg_temp.assert(v_out = '1', 'part6: settling a stopped link does not stop the working one');
  v_out := pg_temp.svc(format($q$select public.librum_author_link_settle(%L, false)::text$q$, v_old));
  perform pg_temp.assert(
    exists (select 1 from public.librum_author_links where token_hash = encode(sha256(convert_to(v_old, 'UTF8')), 'hex')),
    'part6: a stopped link is never deleted');
  perform pg_temp.svc($q$select public.librum_author_link_settle(repeat('b', 64), true)::text$q$);
  perform pg_temp.svc($q$select public.librum_author_link_settle('nope', false)::text$q$);
  perform pg_temp.svc($q$select public.librum_author_link_settle(null, true)::text$q$);
  perform pg_temp.assert((select count(*) = 1 from public.librum_author_links where librum_author_id = v_y and revoked_at is null),
    'part6: exactly one link of Y works');
end;
$$;

-- ============================================================
-- Part 7: at most 20 request-page links in 24 hours (fx3 a).
-- ============================================================
do $$
declare
  v_x uuid := (select id from pg_temp.ids where k = 'x');
  v_y uuid := (select id from pg_temp.ids where k = 'y');
  v_out text;
begin
  -- 19 request-page links of X in the last 24 hours (over an hour ago,
  -- so X's own hourly limit is not what stops them).
  insert into public.librum_author_links (librum_author_id, token_hash, created_at, expires_at, sent_by, revoked_at)
  select v_x, encode(sha256(convert_to('p131-' || g, 'UTF8')), 'hex'), now() - interval '2 hours', now() + interval '29 days', null, now()
    from generate_series(1, 19) g;
  -- One staff link today: never counted.
  perform pg_temp.svc(format($q$select code from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_y));

  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link('y131@example.test')$q$);
  perform pg_temp.assert(v_out = '1', 'part7: the 20th request-page link in 24 hours is sent');
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link('y131@example.test')$q$);
  perform pg_temp.assert(v_out = '0', 'part7: the 21st gets nothing, silently');
  v_out := pg_temp.svc(format($q$select count(*)::text from public.librum_author_new_link('e1310000-0000-4000-8000-0000000000f1', %L)$q$, v_y));
  perform pg_temp.assert(v_out = '1', 'part7: staff Send link is not capped');

  -- One of the 20 moves past 24 hours: a request is sent again.
  update public.librum_author_links set created_at = now() - interval '25 hours'
   where token_hash = encode(sha256(convert_to('p131-1', 'UTF8')), 'hex');
  v_out := pg_temp.svc($q$select count(*)::text from public.librum_author_request_link('y131@example.test')$q$);
  perform pg_temp.assert(v_out = '1', 'part7: links older than 24 hours do not count');
end;
$$;

select pg_temp.assert((select n from pg_temp.assertions_run) >= 50, 'all assertions ran');
select 'PASS: 131_librum_author_sales_fixes (' || n || ' assertions)' from pg_temp.assertions_run;

rollback;
