-- PUB build 1 part 1: the Librum publisher account (Renato 2026-12-03,
-- pe1 a, lp1-lp7; design /mnt/project-files/librum-publisher-2026-11-27/
-- PUB-DESIGN-r3.md).
--
-- Librum publishes books for authors who do not self-publish. Those
-- books belong to ONE account, the Librum account, that nobody signs in
-- to (its auth user is banned by the app when it is made). Owner and
-- Admin staff edit its books from Admin with their own logins, through
-- the same editor authors use; every change is recorded with the staff
-- member's id in admin_audit_log.
--
-- What this adds:
-- 1. librum_publisher_account: one row, the Librum account's profile id.
--    Service role only.
-- 2. create_librum_publisher_account(profile, actor): makes a freshly
--    created reader account the Librum account (author role, name
--    "Librum", which also gives it its default pen name through the
--    existing pen-name triggers) and records who did it. Service role
--    only; the app calls it after an Owner presses the button.
-- 3. record_librum_staff_action(actor, action, book, metadata): one
--    audit row per staff change to a Librum book or author name. Service
--    role only; refuses a non-staff actor and an action outside the list.
-- 4. assert_book_author_caller(author): the one rule for the three
--    review functions below: the author is the signed-in caller, or the
--    caller is the service role acting for the Librum account.
-- 5. book_review_state_for / request_book_review_for /
--    withdraw_book_review_for (book, author): the bodies of today's
--    book_review_state, request_book_review and withdraw_book_review,
--    unchanged except that the author comes from the argument (and is
--    checked by 4). Service role only.
--    book_review_state, request_book_review and withdraw_book_review stay
--    with their names, arguments and grants (authenticated) and now call
--    the _for function with auth.uid(), so authors see no change.
--
-- Nothing here is readable or writable by anon or authenticated.
-- Rollback: supabase/tests/128_librum_publisher_account.rollback.sql

-- ------------------------------------------------------------
-- 1. The Librum account
-- ------------------------------------------------------------
create table public.librum_publisher_account (
  only_row boolean primary key default true
    constraint librum_publisher_account_only_row_check check (only_row),
  profile_id uuid not null
    constraint librum_publisher_account_profile_id_key unique
    references public.profiles(id) on delete restrict,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.librum_publisher_account enable row level security;

revoke all on table public.librum_publisher_account from public, anon, authenticated, service_role;
grant select on table public.librum_publisher_account to service_role;

-- ------------------------------------------------------------
-- 2. Making the account (once)
-- ------------------------------------------------------------
create function public.create_librum_publisher_account(p_profile_id uuid, p_actor_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_profile_id is null or p_actor_id is null then
    raise exception 'missing argument';
  end if;
  if not exists (select 1 from public.staff_members sm where sm.user_id = p_actor_id and sm.role = 'owner') then
    raise exception 'not authorized';
  end if;

  -- One account only; a second call is told, never a second row.
  perform 1 from public.librum_publisher_account for update;
  if found then
    return 'exists';
  end if;

  select pr.role into v_role from public.profiles pr where pr.id = p_profile_id for update;
  if not found then
    raise exception 'no profile for this id';
  end if;
  -- Only a brand-new account: a reader with no books, no pen names and
  -- no staff row.
  if v_role is distinct from 'reader'
     or exists (select 1 from public.books b where b.author_id = p_profile_id)
     or exists (select 1 from public.pen_names pn where pn.author_id = p_profile_id)
     or exists (select 1 from public.staff_members sm where sm.user_id = p_profile_id)
  then
    raise exception 'not a new account';
  end if;

  update public.profiles
     set role = 'author',
         display_name = 'Librum',
         public_author_name = 'Librum'
   where id = p_profile_id;

  insert into public.librum_publisher_account (only_row, profile_id, created_by)
  values (true, p_profile_id, p_actor_id);

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, 'librum.account_created', 'profiles', p_profile_id, '{}'::jsonb);

  return 'created';
end;
$$;

revoke all on function public.create_librum_publisher_account(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.create_librum_publisher_account(uuid, uuid) to service_role;

-- ------------------------------------------------------------
-- 3. Who changed what
-- ------------------------------------------------------------
create function public.record_librum_staff_action(
  p_actor_id uuid,
  p_action text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null
     or not exists (select 1 from public.staff_members sm
                     where sm.user_id = p_actor_id and sm.role in ('owner', 'admin'))
  then
    raise exception 'not authorized';
  end if;
  if p_action not in (
    'librum.book_created', 'librum.book_details_saved', 'librum.book_content_saved',
    'librum.book_pricing_saved', 'librum.book_sent_for_review', 'librum.book_review_cancelled',
    'librum.book_published', 'librum.series_created', 'librum.author_name_added', 'librum.author_name_saved'
  ) then
    raise exception 'invalid action';
  end if;

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata)
  values (
    p_actor_id,
    p_action,
    case when p_action like 'librum.author_name%' then 'pen_names'
         when p_action = 'librum.series_created' then 'series'
         else 'books' end,
    p_target_id,
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.record_librum_staff_action(uuid, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.record_librum_staff_action(uuid, text, uuid, jsonb) to service_role;

-- ------------------------------------------------------------
-- 4. The author rule for the review functions
-- ------------------------------------------------------------
create function public.assert_book_author_caller(p_author_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- The signed-in author (today's wrappers pass auth.uid()).
  if p_author_id is not distinct from auth.uid() then
    return;
  end if;
  -- The server, for the Librum account only. The role GUC is the
  -- caller's role even inside SECURITY DEFINER.
  if pg_catalog.current_setting('role', true) = 'service_role'
     and exists (select 1 from public.librum_publisher_account a where a.profile_id = p_author_id)
  then
    return;
  end if;
  raise exception 'no book found for this id';
end;
$$;

revoke all on function public.assert_book_author_caller(uuid)
  from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 5. The review functions, author from the argument
-- ------------------------------------------------------------
-- book_review_state body: migration 20261104170000 (BD15 P5b-1).
create function public.book_review_state_for(p_book_id uuid, p_author_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_book record;
  v_latest record;
begin
  v_actor_id := p_author_id;
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  perform public.assert_book_author_caller(v_actor_id);

  select bo.id, bo.author_id, bo.file_path, bo.cover_path, bo.original_author, bo.description, bo.is_adult
    into v_book
    from public.books bo
   where bo.id = p_book_id;

  if not found or v_book.author_id is distinct from v_actor_id then
    raise exception 'no book found for this id';
  end if;

  select r.status, r.reason, r.message_to_author, r.decided_at
    into v_latest
    from public.book_reviews r
   where r.book_id = p_book_id
   order by r.submitted_at desc, coalesce(r.decided_at, 'infinity'::timestamptz) desc, r.id desc
   limit 1;

  return pg_catalog.jsonb_build_object(
    'pending', exists (
      select 1 from public.book_reviews r
       where r.book_id = p_book_id and r.status = 'pending'
    ),
    'approval_valid', public.book_review_approval_valid(p_book_id, v_book.file_path, v_book.cover_path,
                                                        v_book.original_author, v_book.description, v_book.is_adult),
    'latest_sent_back', case
      when v_latest.status = 'sent_back' then pg_catalog.jsonb_build_object(
        'reason', v_latest.reason,
        'message', v_latest.message_to_author,
        'decided_at', v_latest.decided_at
      )
      else null
    end
  );
end;
$$;

revoke all on function public.book_review_state_for(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.book_review_state_for(uuid, uuid) to service_role;

create or replace function public.book_review_state(p_book_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  return public.book_review_state_for(p_book_id, v_actor_id);
end;
$$;

-- withdraw_book_review body: migration 20261020120000.
create function public.withdraw_book_review_for(p_book_id uuid, p_author_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_review_id uuid;
begin
  v_actor_id := p_author_id;
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  perform public.assert_book_author_caller(v_actor_id);

  perform 1
    from public.books bo
   where bo.id = p_book_id
     and bo.author_id = v_actor_id
     for update;
  if not found then
    raise exception 'no book found for this id';
  end if;

  update public.book_reviews
     set status = 'withdrawn',
         decided_at = pg_catalog.now(),
         decided_by = v_actor_id
   where book_id = p_book_id
     and status = 'pending'
  returning id into v_review_id;

  if v_review_id is null then
    raise exception 'this book is not waiting for review';
  end if;
end;
$$;

revoke all on function public.withdraw_book_review_for(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.withdraw_book_review_for(uuid, uuid) to service_role;

create or replace function public.withdraw_book_review(p_book_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  perform public.withdraw_book_review_for(p_book_id, v_actor_id);
end;
$$;

-- request_book_review body: migration 20261124150000 (G1).
create function public.request_book_review_for(p_book_id uuid, p_author_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_book record;
  v_change record;
  v_pending record;
  v_review_id uuid;
  v_file_path text;
  v_cover_path text;
  v_original_author text;
  v_description text;
  v_is_adult boolean;
  v_release_date date;
  v_today date;
begin
  v_actor_id := p_author_id;
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  perform public.assert_book_author_caller(v_actor_id);

  select bo.id, bo.title, bo.author_id, bo.status, bo.file_path, bo.cover_path, bo.original_author,
         bo.description, bo.is_adult, bo.categories, bo.release_date, bo.preorder_count, bo.pd_work_id, bo.price_all
    into v_book
    from public.books bo
   where bo.id = p_book_id
     for update;

  if not found or v_book.author_id is distinct from v_actor_id then
    raise exception 'no book found for this id';
  end if;

  if v_book.status not in ('draft', 'published', 'preorder') then
    raise exception 'this book is already published';
  end if;

  if exists (
    select 1 from public.book_takedowns t
     where t.book_id = p_book_id and t.lifted_at is null
  ) then
    raise exception 'Librum took this book down. It can''t be published again until Librum allows it.'
      using errcode = 'LB460';
  end if;

  v_release_date := null;
  if v_book.status in ('published', 'preorder') then
    -- BD15 P5b-1: a live book sends its pending changes; it stays live.
    -- BD16: so does a pre-order (its final file comes this way).
    select c.file_path, c.cover_path, c.original_author, c.description, c.is_adult
      into v_change
      from public.book_pending_changes c
     where c.book_id = p_book_id;
    if not found
       or (v_change.file_path, v_change.cover_path, v_change.original_author, v_change.description, v_change.is_adult)
          is not distinct from
          (v_book.file_path, v_book.cover_path, v_book.original_author, v_book.description, v_book.is_adult)
    then
      raise exception 'this live book has no changes to send'
        using errcode = 'LB494';
    end if;
    v_file_path := v_change.file_path;
    v_cover_path := v_change.cover_path;
    v_original_author := v_change.original_author;
    v_description := v_change.description;
    v_is_adult := v_change.is_adult;
    if v_is_adult and v_book.categories && array['Për fëmijë', 'Për të rinj']::text[] then
      raise exception 'An 18+ book can''t be in the children''s or teen categories.'
        using errcode = 'LB493';
    end if;
  else
    v_file_path := v_book.file_path;
    v_cover_path := v_book.cover_path;
    v_original_author := v_book.original_author;
    v_description := v_book.description;
    v_is_adult := v_book.is_adult;
    if v_book.release_date is not null then
      -- BD16: a draft with a release date asks for a pre-order listing.
      if v_book.preorder_count >= 2 then
        raise exception 'This book has had its 2 pre-orders. It can still be published normally.'
          using errcode = 'LB501';
      end if;
      if v_book.pd_work_id is not null
         or (select d.basis
               from public.book_rights_declarations d
              where d.book_id = p_book_id
              order by d.declared_at desc, d.id desc
              limit 1) = 'public_domain'
      then
        raise exception 'A public-domain book can''t be a pre-order.'
          using errcode = 'LB502';
      end if;
      v_today := public.tirana_today();
      if v_book.release_date < v_today + 14
         or v_book.release_date > (v_today + interval '6 months')::date
      then
        raise exception 'A pre-order''s release date is 14 days to 6 months from today.'
          using errcode = 'LB500';
      end if;
      v_release_date := v_book.release_date;
    elsif public.book_review_approval_valid(p_book_id, v_file_path, v_cover_path, v_original_author,
                                            v_description, v_is_adult) then
      raise exception 'this book is already approved';
    end if;
  end if;

  -- BD15 P5a: the Content tab's three answers (manuscript, cover, "AI
  -- used") are required before Librum is asked to look at the book. An
  -- already approved draft is answered above (it needs no new review).
  -- BD16 (D5): a pre-order's manuscript may come later.
  if (v_file_path is null and v_release_date is null and v_book.status <> 'preorder')
     or v_cover_path is null
     or not exists (select 1 from public.book_ai_disclosures d where d.book_id = p_book_id)
  then
    raise exception 'this book needs a manuscript, a cover and the AI answer before review'
      using errcode = 'LB489';
  end if;

  -- G1 (Renato 11-24, "gr a"): a PAID draft also needs the author's
  -- Payment & tax details (tax details + lek bank account) before
  -- Librum is asked to look at it -- the database's own copy of the
  -- app's checkPublishGate rule (BUILD 3, sg1 a). A free book never
  -- asks. Live books and pre-orders sending changes are not re-gated,
  -- the same as the app. Yes/no only: no value is read or echoed.
  if v_book.status = 'draft'
     and coalesce(v_book.price_all, 0) > 0
     and not public.author_payment_details_ready_for(v_actor_id)
  then
    raise exception 'a paid book needs the Payment & tax details before review'
      using errcode = 'LB527';
  end if;

  select r.id, r.file_path, r.cover_path, r.original_author, r.description, r.is_adult, r.release_date
    into v_pending
    from public.book_reviews r
   where r.book_id = p_book_id
     and r.status = 'pending'
     for update;

  if found then
    if (v_pending.file_path, v_pending.cover_path, v_pending.original_author, v_pending.description,
        v_pending.is_adult, v_pending.release_date)
       is not distinct from
       (v_file_path, v_cover_path, v_original_author, v_description, v_is_adult, v_release_date) then
      raise exception 'this book is already waiting for review';
    end if;
    update public.book_reviews
       set status = 'cancelled',
           decided_at = pg_catalog.now()
     where id = v_pending.id;
  end if;

  insert into public.book_reviews (book_id, book_title, author_id, file_path, cover_path, original_author,
                                   description, is_adult, release_date, status)
  values (p_book_id, v_book.title, v_book.author_id, v_file_path, v_cover_path, v_original_author,
          v_description, v_is_adult, v_release_date, 'pending')
  returning id into v_review_id;

  return v_review_id;
end;
$$;

revoke all on function public.request_book_review_for(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.request_book_review_for(uuid, uuid) to service_role;

create or replace function public.request_book_review(p_book_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  return public.request_book_review_for(p_book_id, v_actor_id);
end;
$$;

-- The three wrappers keep the grants they had (create or replace keeps
-- them): execute for authenticated only.
