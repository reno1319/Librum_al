-- LOCAL/DISPOSABLE DATABASE TEST ONLY.
-- Do not execute against Staging or Production.
--
-- Committed SQL regression suite for Amazon book page P6, review titles
-- (supabase/migrations/20261128180000_review_titles.sql). Renato's
-- answers bp11 a (optional, up to 80), rt1 a (title alone is fine),
-- rt2 a (a bad title is rejected with the whole review, as today).
--
-- * part1 shapes and grants: reviews.title and its check; the five-
--   argument submit_reader_review (definer, empty search_path,
--   authenticated only, the four-argument one gone); public_reviews and
--   staff_list_pending_reader_reviews() end with `title`; grants kept.
-- * part2 saving: trimmed; blank means none; 80 ok, 81 refused
--   ('title_too_long'); control characters refused ('bad_title');
--   title alone with no text; a four-argument call still works and
--   saves no title; nothing refused is saved.
-- * part3 moderation and display: the queue shows the title; approved,
--   public_reviews shows it; an identical resubmission (title too) is
--   'unchanged'; changing only the title takes the review back to
--   'pending' and off the page; removing the title also counts; a
--   rejection keeps the title for the reader to fix.
-- * part4 the column check itself refuses untrimmed, empty, too long
--   and control-character titles written directly.
--
-- To reproduce, from the repo root, against a disposable PostgreSQL 17
-- instance:
--
--   createdb librum_test
--   psql -d librum_test -f supabase/tests/00_stub_supabase_platform.sql
--   psql -d librum_test -f supabase/schema.sql
--   psql -d librum_test -v ON_ERROR_STOP=1 -f supabase/tests/124_review_titles.test.sql
--
-- Against the BASE schema it fails at part1 (no title column): the
-- negative control. Everything runs inside one transaction and is
-- rolled back.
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

create function pg_temp.run_as(p_role text, p_sub text, p_sql text) returns text
  language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_rows bigint;
  v_out text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_sub, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := 'OK:' || v_rows;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    v_out := v_state || ':' || v_msg;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return v_out;
end;
$$;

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

-- Accounts: author A (one book), readers R and S (paid), moderator M.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1240000-0000-4000-8000-00000000000a', 'p124-a@test', now(), '{"role":"author","display_name":"P124 Author"}'),
  ('e1240000-0000-4000-8000-0000000000aa', 'p124-r@test', now(), '{"role":"reader","display_name":"P124 R"}'),
  ('e1240000-0000-4000-8000-0000000000bb', 'p124-s@test', now(), '{"role":"reader","display_name":"P124 S"}'),
  ('e1240000-0000-4000-8000-0000000000f3', 'p124-m@test', now(), '{"role":"reader","display_name":"P124 M"}');

insert into public.staff_members (user_id, role) values
  ('e1240000-0000-4000-8000-0000000000f3', 'moderator');

insert into public.books (id, author_id, title, status, price_all, published_at, pen_name_id) values
  ('e1240001-0000-4000-8000-0000000000a1', 'e1240000-0000-4000-8000-00000000000a', 'P124 Book', 'published', 199, now(), null);

insert into public.purchases (book_id, reader_id, stripe_checkout_session_id, amount_cents, refunded_at) values
  ('e1240001-0000-4000-8000-0000000000a1', 'e1240000-0000-4000-8000-0000000000aa', 'cs_p124_r', 19900, null),
  ('e1240001-0000-4000-8000-0000000000a1', 'e1240000-0000-4000-8000-0000000000bb', 'cs_p124_s', 19900, null);

-- Five arguments, the title last.
create function pg_temp.submit(p_sub text, p_rating integer, p_body text, p_name text, p_title text) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', p_sub,
    format('select public.submit_reader_review(%L::uuid, %s, %L, %L, %L)',
           'e1240001-0000-4000-8000-0000000000a1', p_rating, p_body, p_name, p_title));
$$;

create function pg_temp.row_of(p_reader text) returns text
  language sql stable as $$
  select status || '|' || coalesce(title, '<null>') || '|' || body from public.reviews
   where reader_id = p_reader::uuid and book_id = 'e1240001-0000-4000-8000-0000000000a1';
$$;

create function pg_temp.approve(p_reader text) returns text
  language sql as $$
  select pg_temp.value_as('authenticated', 'e1240000-0000-4000-8000-0000000000f3',
    format('select public.staff_approve_reader_review(%L::uuid, %L::timestamptz)',
           (select id from public.reviews where reader_id = p_reader::uuid),
           (select updated_at from public.reviews where reader_id = p_reader::uuid)));
$$;

create function pg_temp.public_titles() returns text
  language sql as $$
  select pg_temp.value_as('anon', null,
    'select coalesce(string_agg(coalesce(title, ''<null>'') || ''|'' || body, '';'' order by body), '''')
       from public.public_reviews where book_id = ''e1240001-0000-4000-8000-0000000000a1''');
$$;

-- ============================================================
-- Part 1: shapes and grants.
-- ============================================================
do $$
declare
  v_fn text := 'public.submit_reader_review(uuid,integer,text,text,text)';
begin
  perform pg_temp.assert(
    (select data_type || '|' || is_nullable || '|' || coalesce(column_default, '<none>')
       from information_schema.columns
      where table_schema = 'public' and table_name = 'reviews' and column_name = 'title') = 'text|YES|<none>',
    'part1: reviews.title is a nullable text column with no default');

  perform pg_temp.assert(pg_temp.cols('public.public_reviews') = 'id,book_id,rating,body,created_at,reviewer_name,verified,reviewer_is_author,title',
    'part1: public_reviews ends with title, still no reader_id');
  perform pg_temp.assert(has_table_privilege('anon', 'public.public_reviews', 'SELECT')
    and has_table_privilege('authenticated', 'public.public_reviews', 'SELECT')
    and not has_table_privilege('anon', 'public.public_reviews', 'INSERT, UPDATE, DELETE'),
    'part1: public_reviews keeps its SELECT grants');

  perform pg_temp.assert(to_regprocedure('public.submit_reader_review(uuid,integer,text,text)') is null,
    'part1: the four-argument submit_reader_review is gone (no overload)');
  perform pg_temp.assert(not has_function_privilege('public', v_fn, 'EXECUTE')
      and not has_function_privilege('anon', v_fn, 'EXECUTE')
      and has_function_privilege('authenticated', v_fn, 'EXECUTE')
      and not has_function_privilege('service_role', v_fn, 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc
            where oid = v_fn::regprocedure),
    'part1: submit_reader_review(5 args) is definer, empty search_path, authenticated only');
  perform pg_temp.assert((select pronargdefaults from pg_catalog.pg_proc where oid = v_fn::regprocedure) = 1,
    'part1: p_title has a default (four-argument callers keep working)');

  perform pg_temp.assert(not has_function_privilege('public', 'public.staff_list_pending_reader_reviews()', 'EXECUTE')
      and not has_function_privilege('anon', 'public.staff_list_pending_reader_reviews()', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.staff_list_pending_reader_reviews()', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.staff_list_pending_reader_reviews()', 'EXECUTE')
      and (select prosecdef and proconfig = array['search_path=""'] from pg_catalog.pg_proc
            where oid = 'public.staff_list_pending_reader_reviews()'::regprocedure),
    'part1: the queue function keeps its grant and settings');
  perform pg_temp.assert(
    (select array_to_string(proargnames[15:15], ',') from pg_catalog.pg_proc
      where oid = 'public.staff_list_pending_reader_reviews()'::regprocedure) = 'title'
    and (select pronargs from pg_catalog.pg_proc
          where oid = 'public.staff_list_pending_reader_reviews()'::regprocedure) = 0,
    'part1: the queue returns title as its 15th (last) column');

  perform pg_temp.assert(pg_temp.value_as('anon', null,
      $q$select public.submit_reader_review('e1240001-0000-4000-8000-0000000000a1', 5, 'x', 'Anon', 'T')$q$) like '42501:%',
    'part1: anon cannot call submit_reader_review');
  perform pg_temp.assert(pg_temp.run_as('authenticated', 'e1240000-0000-4000-8000-0000000000aa',
      $q$update public.reviews set title = 'x'$q$) like '42501:%',
    'part1: a reader cannot write a title directly');
end $$;

-- ============================================================
-- Part 2: saving.
-- ============================================================
do $$
declare
  r text := 'e1240000-0000-4000-8000-0000000000aa';
  s text := 'e1240000-0000-4000-8000-0000000000bb';
begin
  perform pg_temp.assert(pg_temp.submit(r, 5, 'x', 'Lexuesi R', repeat('t', 81)) = 'title_too_long', 'part2: 81 characters refused');
  perform pg_temp.assert(pg_temp.submit(r, 5, 'x', 'Lexuesi R', 'Ana' || chr(10) || 'Bot') = 'bad_title', 'part2: a newline refused');
  perform pg_temp.assert(pg_temp.submit(r, 5, 'x', 'Lexuesi R', 'Ana' || chr(9) || 'Bot') = 'bad_title', 'part2: a tab refused');
  perform pg_temp.assert(pg_temp.submit(r, 0, 'x', 'Lexuesi R', 'Mirë') = 'bad_rating', 'part2: the rating is still checked first');
  perform pg_temp.assert((select count(*) from public.reviews) = 0, 'part2: no refusal saved a review');

  perform pg_temp.assert(pg_temp.submit(r, 5, 'x', 'Lexuesi R', '  ' || repeat('ë', 80) || '  ') = 'pending', 'part2: 80 characters (after trimming) saved');
  perform pg_temp.assert(pg_temp.row_of(r) = 'pending|' || repeat('ë', 80) || '|x', 'part2: the title is stored trimmed');

  perform pg_temp.assert(pg_temp.submit(r, 5, 'x', null, '   ') = 'pending', 'part2: a blank title is saved');
  perform pg_temp.assert(pg_temp.row_of(r) = 'pending|<null>|x', 'part2: blank means no title (null)');

  -- rt1 a: stars + title, no text.
  perform pg_temp.assert(pg_temp.submit(s, 4, '', 'Lexuesi S', 'Më ktheu në fëmijëri') = 'pending', 'part2: a title with no text is saved');
  perform pg_temp.assert(pg_temp.row_of(s) = 'pending|Më ktheu në fëmijëri|', 'part2: title alone, empty body');

  -- A caller that sends only four arguments still works and saves no title.
  perform pg_temp.assert(pg_temp.value_as('authenticated', r,
      $q$select public.submit_reader_review('e1240001-0000-4000-8000-0000000000a1', 3, 'katër', null)$q$) = 'pending',
    'part2: a four-argument call still works');
  perform pg_temp.assert(pg_temp.row_of(r) = 'pending|<null>|katër', 'part2: the four-argument call saves no title');
end $$;

-- ============================================================
-- Part 3: moderation and display.
-- ============================================================
do $$
declare
  r text := 'e1240000-0000-4000-8000-0000000000aa';
  s text := 'e1240000-0000-4000-8000-0000000000bb';
begin
  perform pg_temp.assert(pg_temp.submit(r, 5, 'Teksti', null, 'E lexova brenda një nate') = 'pending', 'part3: R adds a title');
  perform pg_temp.assert(pg_temp.value_as('authenticated', 'e1240000-0000-4000-8000-0000000000f3',
      $q$select string_agg(review_name || '|' || coalesce(title, '<null>') || '|' || body, ';' order by review_name)
           from public.staff_list_pending_reader_reviews()$q$)
      = 'Lexuesi R|E lexova brenda një nate|Teksti;Lexuesi S|Më ktheu në fëmijëri|',
    'part3: the queue shows each title');
  perform pg_temp.assert(pg_temp.public_titles() = '', 'part3: pending titles are not public');

  perform pg_temp.assert(pg_temp.approve(r) = 'approved' and pg_temp.approve(s) = 'approved', 'part3: both approved');
  perform pg_temp.assert(pg_temp.public_titles() = 'Më ktheu në fëmijëri|;E lexova brenda një nate|Teksti',
    'part3: public_reviews shows the approved titles');

  -- Identical resubmission (title too, after trimming) changes nothing.
  perform pg_temp.assert(pg_temp.submit(r, 5, 'Teksti', null, ' E lexova brenda një nate ') = 'unchanged',
    'part3: same stars, text and title is unchanged');
  perform pg_temp.assert(pg_temp.row_of(r) like 'approved|%', 'part3: still approved');

  -- Changing only the title is an edit (Q1a): pending and off the page.
  perform pg_temp.assert(pg_temp.submit(r, 5, 'Teksti', null, 'Titull tjetër') = 'pending', 'part3: a new title alone is an edit');
  perform pg_temp.assert(pg_temp.row_of(r) = 'pending|Titull tjetër|Teksti', 'part3: the new title waits');
  perform pg_temp.assert(pg_temp.public_titles() = 'Më ktheu në fëmijëri|', 'part3: the edited review left the page');

  -- Removing the title is an edit too.
  perform pg_temp.assert(pg_temp.submit(s, 4, '', null, '') = 'pending', 'part3: removing the title is an edit');
  perform pg_temp.assert(pg_temp.row_of(s) = 'pending|<null>|', 'part3: the title is gone');

  -- rt2 a: a bad title is rejected with the whole review; the reader
  -- still has it to fix.
  perform pg_temp.assert(pg_temp.value_as('authenticated', 'e1240000-0000-4000-8000-0000000000f3',
      format('select public.staff_reject_reader_review(%L::uuid, %L::timestamptz, %L, null)',
             (select id from public.reviews where reader_id = r::uuid),
             (select updated_at from public.reviews where reader_id = r::uuid), 'advertising')) = 'rejected',
    'part3: staff reject the review over its title');
  perform pg_temp.assert(pg_temp.value_as('authenticated', r,
      'select status || ''|'' || title || ''|'' || rejection_reason from public.reviews') = 'rejected|Titull tjetër|advertising',
    'part3: the reader reads their own rejected review with its title');
end $$;

-- ============================================================
-- Part 4: the column check.
-- ============================================================
do $$
declare
  v_id uuid := (select id from public.reviews where reader_id = 'e1240000-0000-4000-8000-0000000000aa');
  v_bad text;
begin
  foreach v_bad in array array[' x', 'x ', '', repeat('t', 81), 'a' || chr(10) || 'b'] loop
    begin
      update public.reviews set title = v_bad where id = v_id;
      perform pg_temp.assert(false, format('part4: title %L should be refused', v_bad));
    exception when check_violation then
      perform pg_temp.assert(true, format('part4: title %L refused by the check', v_bad));
    end;
  end loop;
end $$;

select pg_temp.assert((select n from pg_temp.assertions_run) = 42, 'all 42 assertions ran');

rollback;
