-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for Amazon book page P6
-- (supabase/migrations/20261128180000_review_titles.sql).
-- Puts back the four-argument submit_reader_review() and the 14-column
-- staff_list_pending_reader_reviews(), exactly as BD13
-- (20261102120000_bd13_reader_reviews) made them, with the same grants.
--
-- Deliberately LEFT in place (like 088's rollback leaves public_reviews):
-- the reviews.title column and public_reviews' last column `title`.
-- Removing a view column means dropping and recreating the view and its
-- grants; leaving them is harmless to the old code, which never selects
-- them. No data changes: titles already saved stay in the table, are no
-- longer written, and an old-code edit of such a review keeps its title.
-- Revert the P6 app code first: it calls the function with p_title.
-- Applying 20261128180000 again after this rollback needs its step 1
-- (add column title) skipped: the column is still there.

begin;

drop function public.submit_reader_review(uuid, integer, text, text, text);
drop function public.staff_list_pending_reader_reviews();

create function public.submit_reader_review(
  p_book_id uuid,
  p_rating integer,
  p_body text,
  p_review_name text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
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
  if found
     and v_existing.status = 'approved'
     and v_existing.rating = p_rating
     and v_existing.body = v_body then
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
           status = 'pending',
           rejection_reason = null,
           rejection_note = null,
           updated_at = now()
     where id = v_existing.id;
  else
    insert into public.reviews (book_id, reader_id, rating, body, status, updated_at)
    values (p_book_id, v_uid, p_rating, v_body, 'pending', now());
  end if;

  return 'pending';
end;
$$;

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
  reviewer_is_author boolean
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
           exists (select 1 from public.books b2 where b2.author_id = r.reader_id)
      from public.reviews r
      join public.books b on b.id = r.book_id
      join public.profiles p on p.id = r.reader_id
      left join auth.users u on u.id = r.reader_id
     where r.status = 'pending'
     order by r.updated_at asc, r.id asc;
end;
$$;

revoke all on function public.submit_reader_review(uuid, integer, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_reader_review(uuid, integer, text, text) to authenticated;
revoke all on function public.staff_list_pending_reader_reviews() from public, anon, authenticated, service_role;
grant execute on function public.staff_list_pending_reader_reviews() to authenticated;

commit;
