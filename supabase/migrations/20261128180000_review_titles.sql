-- AMAZON BOOK PAGE P6 (item 17): a title on a reader review. Renato's
-- answers 2026-11-28: bp11 a (optional, up to 80 characters), rt1 a
-- (stars + a title with no comment is fine), rt2 a (a title that breaks
-- the rules is handled like the text today: staff reject the whole
-- review with a reason from the fixed list; no new staff action).
--
-- WHAT CHANGES:
--   1. public.reviews.title: null (no title) or 1..80 characters,
--      trimmed, no control characters. Existing reviews keep null and
--      show as before.
--   2. submit_reader_review() takes the title as a fifth argument
--      p_title (default null, so a caller that sends only four still
--      works and saves no title). Empty or blank means no title. It is
--      part of the review: a new or changed title lands the review as
--      'pending' (BD13 Q1a), and an approved review resubmitted with
--      the same stars, text AND title is still 'unchanged'. New refusals
--      'title_too_long' (over 80) and 'bad_title' (control characters).
--      Everything else is unchanged from BD13 (20261102120000).
--   3. public_reviews gets `title` as its LAST column, so CREATE OR
--      REPLACE keeps every grant. The body is the view of
--      20261118190000_account_deletion_reviews_stay_visible plus that
--      column.
--   4. staff_list_pending_reader_reviews() also returns `title` (last
--      column), so the Admin queue shows it next to the text. Its return
--      type changes, so it is dropped and created again with the same
--      body and the same grant.
--
-- The reader still reads their own row from public.reviews (own-row
-- SELECT policy), which now includes the title; no grant changes.

-- ------------------------------------------------------------
-- 1. The column
-- ------------------------------------------------------------
alter table public.reviews
  add column title text
    constraint reviews_title_check
    check (title is null
           or (char_length(title) between 1 and 80
               and title = btrim(title)
               and title !~ '[[:cntrl:]]'));

-- ------------------------------------------------------------
-- 2. The write path
-- ------------------------------------------------------------
drop function public.submit_reader_review(uuid, integer, text, text);

create function public.submit_reader_review(
  p_book_id uuid,
  p_rating integer,
  p_body text,
  p_review_name text,
  p_title text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_title text := nullif(pg_catalog.btrim(coalesce(p_title, '')), '');
  v_name text;
  v_given text := pg_catalog.btrim(coalesce(p_review_name, ''));
  v_existing public.reviews%rowtype;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    return 'bad_rating';
  end if;

  if v_title is not null and pg_catalog.char_length(v_title) > 80 then
    return 'title_too_long';
  end if;

  if v_title is not null and v_title ~ '[[:cntrl:]]' then
    return 'bad_title';
  end if;

  if pg_catalog.char_length(v_body) > 4000 then
    return 'too_long';
  end if;

  if exists (select 1 from public.books b where b.id = p_book_id and b.author_id = v_uid) then
    return 'own_book';
  end if;

  if not public.user_owns_book(p_book_id) then
    return 'not_owner';
  end if;

  select * into v_existing
    from public.reviews
   where book_id = p_book_id and reader_id = v_uid
     for update;

  -- An identical resubmission of an approved review is a no-op, even
  -- for a review kept from before BD13 whose account has no name yet.
  -- P6: the title must be identical too.
  if found
     and v_existing.status = 'approved'
     and v_existing.rating = p_rating
     and v_existing.body = v_body
     and v_existing.title is not distinct from v_title then
    return 'unchanged';
  end if;

  select review_name into v_name from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'no profile for this account';
  end if;

  if v_name is null then
    if v_given = '' then
      return 'name_required';
    end if;
    if pg_catalog.char_length(v_given) < 2
       or pg_catalog.char_length(v_given) > 40
       or v_given ~ '[[:cntrl:]]' then
      return 'bad_name';
    end if;
    update public.profiles set review_name = v_given where id = v_uid;
  end if;

  if v_existing.id is not null then
    update public.reviews
       set rating = p_rating,
           body = v_body,
           title = v_title,
           status = 'pending',
           rejection_reason = null,
           rejection_note = null,
           updated_at = now()
     where id = v_existing.id;
  else
    insert into public.reviews (book_id, reader_id, rating, body, title, status, updated_at)
    values (p_book_id, v_uid, p_rating, v_body, v_title, 'pending', now());
  end if;

  return 'pending';
end;
$$;

revoke all on function public.submit_reader_review(uuid, integer, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_reader_review(uuid, integer, text, text, text) to authenticated;

-- ------------------------------------------------------------
-- 3. The public read path: one more column, last
-- ------------------------------------------------------------
create or replace view public.public_reviews
  with (security_barrier)
as
  select r.id, r.book_id, r.rating, r.body, r.created_at,
         coalesce(
           (select p.review_name from public.profiles p where p.id = r.reader_id),
           r.deleted_reader_review_name
         ) as reviewer_name,
         exists (
           select 1 from public.purchases pu
            where pu.book_id = r.book_id
              and pu.reader_id = r.reader_id
              and pu.refunded_at is null
              and pu.amount_cents > 0
              and not exists (
                select 1 from public.payment_disputes d
                 where d.stripe_payment_intent_id = pu.stripe_payment_intent_id
                   and d.status = 'lost'
              )
         ) as verified,
         r.reviewer_is_author,
         r.title
  from public.reviews r
  where r.status = 'approved'
    and exists (select 1 from public.public_books pb where pb.id = r.book_id)
    and not exists (
      select 1 from public.account_suspensions sus
       where sus.user_id = r.reader_id and sus.lifted_at is null
    );

-- ------------------------------------------------------------
-- 4. The Admin queue: one more column, last
-- ------------------------------------------------------------
drop function public.staff_list_pending_reader_reviews();

create function public.staff_list_pending_reader_reviews()
returns table (
  review_id uuid,
  book_id uuid,
  book_title text,
  reader_id uuid,
  rating integer,
  body text,
  review_name text,
  updated_at timestamptz,
  account_created_at timestamptz,
  email_confirmed boolean,
  reviews_total bigint,
  reviews_approved bigint,
  verified boolean,
  reviewer_is_author boolean,
  title text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.staff_has_permission('reports.resolve') then
    raise exception 'not authorized';
  end if;

  return query
    select r.id, r.book_id, b.title, r.reader_id, r.rating, r.body,
           p.review_name, r.updated_at, p.created_at,
           u.email_confirmed_at is not null,
           (select count(*) from public.reviews r2 where r2.reader_id = r.reader_id),
           (select count(*) from public.reviews r2
             where r2.reader_id = r.reader_id and r2.status = 'approved'),
           exists (
             select 1 from public.purchases pu
              where pu.book_id = r.book_id
                and pu.reader_id = r.reader_id
                and pu.refunded_at is null
                and pu.amount_cents > 0
                and not public.payment_intent_has_lost_dispute(pu.stripe_payment_intent_id)
           ),
           exists (select 1 from public.books b2 where b2.author_id = r.reader_id),
           r.title
      from public.reviews r
      join public.books b on b.id = r.book_id
      join public.profiles p on p.id = r.reader_id
      left join auth.users u on u.id = r.reader_id
     where r.status = 'pending'
     order by r.updated_at asc, r.id asc;
end;
$$;

revoke all on function public.staff_list_pending_reader_reviews() from public, anon, authenticated, service_role;
grant execute on function public.staff_list_pending_reader_reviews() to authenticated;
