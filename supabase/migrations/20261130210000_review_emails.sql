-- REVIEW-EMAILS (idea 34 + Master List X3, Renato 2026-11-30, rq1-rq8).
--
-- 34: one "please review this book" email per reader and book, sent by
-- the daily job (src/lib/review-emails.ts) when the reader finished it
-- in the web reader, or 14 days after getting it, whichever comes
-- first (rq1 a); bought and free books alike (rq2 a); only books got
-- after this migration ran (rq4 a); never after a review of any status.
-- X3: the author hears once per review, when staff approve it (rq5 a).
-- Both emails carry a no-login off link (rq3 a, rq7 a).
--
-- What this adds:
-- 1. email_preferences: one row per account, made on first need, with
--    the random off token and the two off switches.
-- 2. review_emails_start: one row, the moment this ran (rq4 a cutoff).
-- 3. review_request_emails: who was already asked about which book.
--    The row is written BEFORE the send (at most once, never twice).
-- 4. reviews.author_notified_at: set before the author email is sent.
--    Every review approved today counts as already told, so a later
--    edit + re-approval of an old review never emails (rq5 a).
-- 5. Three definer functions, callable by service_role only:
--    review_email_off_token(user) -> the account's token (made if new);
--    claim_review_request_emails(limit) -> the readers to ask now,
--      already marked as asked;
--    claim_review_author_email(review) -> the approved review to tell
--      its author about, already marked as told, or nothing.
--
-- Nothing here is readable or writable by anon or authenticated.
-- Rollback: supabase/tests/127_review_emails.rollback.sql

-- ------------------------------------------------------------
-- 1. The off switches
-- ------------------------------------------------------------
create table public.email_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  off_token uuid not null default gen_random_uuid()
    constraint email_preferences_off_token_key unique,
  reader_review_emails_off_at timestamptz,
  author_review_emails_off_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.email_preferences enable row level security;

revoke all on table public.email_preferences from public, anon, authenticated, service_role;
grant select on table public.email_preferences to service_role;
grant update (reader_review_emails_off_at, author_review_emails_off_at)
  on table public.email_preferences to service_role;

-- ------------------------------------------------------------
-- 2. When review requests started (rq4 a)
-- ------------------------------------------------------------
create table public.review_emails_start (
  only_row boolean primary key default true
    constraint review_emails_start_only_row_check check (only_row),
  started_at timestamptz not null default now()
);

insert into public.review_emails_start (only_row) values (true);

alter table public.review_emails_start enable row level security;

revoke all on table public.review_emails_start from public, anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 3. Who was asked about which book
-- ------------------------------------------------------------
create table public.review_request_emails (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id, book_id)
);

alter table public.review_request_emails enable row level security;

revoke all on table public.review_request_emails from public, anon, authenticated, service_role;
-- The job takes a row back only when Resend definitely refused the
-- email (nothing was sent), so the reader is asked the next day.
grant select, delete on table public.review_request_emails to service_role;

-- ------------------------------------------------------------
-- 4. The author was told about this review
-- ------------------------------------------------------------
alter table public.reviews add column author_notified_at timestamptz;

update public.reviews set author_notified_at = now() where status = 'approved';

-- ------------------------------------------------------------
-- 5. The functions
-- ------------------------------------------------------------
create function public.review_email_off_token(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid;
begin
  if p_user is null then
    return null;
  end if;
  insert into public.email_preferences (user_id)
  select p_user
   where exists (select 1 from public.profiles p where p.id = p_user)
  on conflict (user_id) do nothing;
  select e.off_token into v_token from public.email_preferences e where e.user_id = p_user;
  return v_token;
end;
$$;

revoke all on function public.review_email_off_token(uuid) from public, anon, authenticated, service_role;
grant execute on function public.review_email_off_token(uuid) to service_role;

-- The readers to ask now, oldest first, at most p_limit (1..200). Each
-- returned pair is already recorded in review_request_emails, so a
-- second run (or two at once) never returns it again.
create function public.claim_review_request_emails(p_limit integer)
returns table (
  user_id uuid,
  book_id uuid,
  title text,
  pen_name text,
  original_author text,
  off_token uuid
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_start timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'claim_review_request_emails: limit must be 1..200';
  end if;

  select s.started_at into v_start from public.review_emails_start s where s.only_row;
  if v_start is null then
    return;
  end if;

  return query
  with due as (
    select pu.reader_id as uid, pu.book_id as bid, pu.created_at as got_at
      from public.purchases pu
      join public.books b on b.id = pu.book_id
     where pu.reader_id is not null
       and pu.refunded_at is null
       and not public.payment_intent_has_lost_dispute(pu.stripe_payment_intent_id)
       and pu.created_at >= v_start
       and b.status = 'published'
       and b.author_id is distinct from pu.reader_id
       and (
         pg_catalog.now() >= greatest(pu.created_at, coalesce(b.published_at, pu.created_at)) + interval '14 days'
         or exists (
           select 1 from public.reading_places rp
            where rp.user_id = pu.reader_id and rp.book_id = pu.book_id and rp.progress >= 0.995
         )
       )
       and not exists (
         select 1 from public.reviews r where r.book_id = pu.book_id and r.reader_id = pu.reader_id
       )
       and not exists (
         select 1 from public.review_request_emails q where q.user_id = pu.reader_id and q.book_id = pu.book_id
       )
       and not exists (
         select 1 from public.email_preferences e
          where e.user_id = pu.reader_id and e.reader_review_emails_off_at is not null
       )
       and not exists (
         select 1 from public.account_suspensions s where s.user_id = pu.reader_id and s.lifted_at is null
       )
       and not exists (
         select 1 from public.account_deletion_requests d where d.user_id = pu.reader_id
       )
     order by pu.created_at, pu.reader_id, pu.book_id
     limit p_limit
  ),
  claimed as (
    insert into public.review_request_emails (user_id, book_id)
    select due.uid, due.bid from due
    on conflict do nothing
    returning review_request_emails.user_id, review_request_emails.book_id
  )
  select c.user_id, c.book_id, b.title, pn.name, b.original_author,
         public.review_email_off_token(c.user_id)
    from claimed c
    join public.books b on b.id = c.book_id
    left join public.pen_names pn on pn.id = b.pen_name_id;
end;
$$;

revoke all on function public.claim_review_request_emails(integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_review_request_emails(integer) to service_role;

-- X3: marks an approved review as told and returns what the email
-- needs, once. Nothing (no row) when the review is not approved, was
-- already told, or its book has no author. The mark is set even when
-- the author turned these emails off or the account is suspended or
-- being deleted (send = false then), so turning them back on later
-- never sends an old review.
create function public.claim_review_author_email(p_review_id uuid)
returns table (
  author_id uuid,
  book_id uuid,
  book_title text,
  rating integer,
  review_title text,
  review_body text,
  reviewer_name text,
  off_token uuid,
  send boolean
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_review public.reviews%rowtype;
  v_author uuid;
  v_title text;
begin
  update public.reviews r
     set author_notified_at = pg_catalog.now()
   where r.id = p_review_id
     and r.status = 'approved'
     and r.author_notified_at is null
  returning r.* into v_review;
  if not found then
    return;
  end if;

  select b.author_id, b.title into v_author, v_title from public.books b where b.id = v_review.book_id;
  if v_author is null then
    return;
  end if;

  return query
  select v_author,
         v_review.book_id,
         v_title,
         v_review.rating,
         v_review.title,
         v_review.body,
         coalesce(
           (select p.review_name from public.profiles p where p.id = v_review.reader_id),
           v_review.deleted_reader_review_name
         ),
         public.review_email_off_token(v_author),
         not exists (
           select 1 from public.email_preferences e
            where e.user_id = v_author and e.author_review_emails_off_at is not null
         )
         and not exists (
           select 1 from public.account_suspensions s where s.user_id = v_author and s.lifted_at is null
         )
         and not exists (
           select 1 from public.account_deletion_requests d where d.user_id = v_author
         );
end;
$$;

revoke all on function public.claim_review_author_email(uuid) from public, anon, authenticated, service_role;
grant execute on function public.claim_review_author_email(uuid) to service_role;
