-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for the Librum publisher account
-- (supabase/migrations/20261203210000_librum_publisher_account.sql).
-- Puts back the bodies of book_review_state, withdraw_book_review and
-- request_book_review exactly as before (create or replace keeps their
-- grants), then drops the new functions and the table.
-- Data lost: which account is the Librum account (the account itself,
-- its books and pen names stay; it is then an ordinary author account
-- nobody can sign in to). The admin_audit_log rows stay. The app change
-- that goes with it (Admin > Librum's books) must be reverted first, or
-- its calls fail.

begin;

create or replace function public.book_review_state(p_book_id uuid)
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
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;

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

create or replace function public.withdraw_book_review(p_book_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_review_id uuid;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;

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

create or replace function public.request_book_review(p_book_id uuid)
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
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;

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

drop function public.request_book_review_for(uuid, uuid);
drop function public.withdraw_book_review_for(uuid, uuid);
drop function public.book_review_state_for(uuid, uuid);
drop function public.assert_book_author_caller(uuid);
drop function public.record_librum_staff_action(uuid, text, uuid, jsonb);
drop function public.create_librum_publisher_account(uuid, uuid);
drop table public.librum_publisher_account;

commit;
