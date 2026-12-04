-- PUB build 1 part 2: staff do everything an author can on the Librum
-- account's books (Renato 2026-12-04, lp2-1 a), and the database refuses
-- to suspend the Librum account (lp2-2 a; part 1 audit r2 note N3).
--
-- What this adds:
-- 1. record_librum_staff_action: the same function, with seven more
--    actions (changes discarded, unpublished, deleted, pre-order
--    cancelled, pre-order date moved, sale saved, sale ended).
-- 2. push_preorder_release_date_for(book, date, author): the body of
--    today's push_preorder_release_date, unchanged except that the author
--    comes from the argument (checked by assert_book_author_caller, part
--    1: the signed-in author, or the service role for the Librum
--    account). Service role only. push_preorder_release_date keeps its
--    name, arguments and grant (authenticated) and calls it with
--    auth.uid(), so authors see no change.
-- 3. librum_book_sale_state(book), librum_set_book_sale(book, price,
--    first, last, actor), librum_end_book_sale(book): the author's sale
--    box for a Librum book. Service role only; they answer for the
--    Librum account's books only, and save the sale as the author's
--    (set_by 'author') through the same book_sale_save / book_sale_end,
--    so every sale rule is the same. The staff member is set_by_user.
-- 4. A trigger on account_suspensions that refuses any suspension of
--    the Librum account (admin_suspend_account, or anything else that
--    writes the row), so its books can't all be taken off sale by it.
--
-- Nothing here is callable by anon or authenticated, except the
-- push_preorder_release_date wrapper as before.
-- Rollback: supabase/tests/129_librum_publisher_part2.rollback.sql

-- ------------------------------------------------------------
-- 1. Who changed what: seven more actions
-- ------------------------------------------------------------
create or replace function public.record_librum_staff_action(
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
    'librum.book_published', 'librum.series_created', 'librum.author_name_added', 'librum.author_name_saved',
    -- PUB part 2.
    'librum.book_changes_discarded', 'librum.book_unpublished', 'librum.book_deleted',
    'librum.preorder_cancelled', 'librum.preorder_date_moved', 'librum.sale_saved', 'librum.sale_ended'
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

-- create or replace keeps its grants: execute for service_role only.

-- ------------------------------------------------------------
-- 2. The pre-order's one date move, author from the argument
-- ------------------------------------------------------------
create function public.push_preorder_release_date_for(p_book_id uuid, p_release_date date, p_author_id uuid)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book record;
begin
  perform public.assert_book_author_caller(p_author_id);

  select bo.id, bo.author_id, bo.status, bo.release_date, bo.preorder_slip_used
    into v_book
    from public.books bo
   where bo.id = p_book_id
     for update;
  if not found or v_book.author_id is distinct from p_author_id then
    raise exception 'no book found for this id';
  end if;
  if v_book.status <> 'preorder' then
    raise exception 'This book is not a pre-order.'
      using errcode = 'LB504';
  end if;
  if v_book.preorder_slip_used then
    raise exception 'This pre-order''s date was already moved once.'
      using errcode = 'LB504';
  end if;
  if public.tirana_today() > v_book.release_date - 3 then
    raise exception 'The manuscript''s due date has passed, so the date can''t be moved now.'
      using errcode = 'LB504';
  end if;
  if p_release_date is null
     or p_release_date <= v_book.release_date
     or p_release_date > v_book.release_date + 30 then
    raise exception 'A pre-order''s date moves later by 1 to 30 days.'
      using errcode = 'LB504';
  end if;

  perform pg_catalog.set_config('librum.preorder_write', 'on', true);
  update public.books
     set release_date = p_release_date,
         preorder_slip_used = true
   where id = p_book_id;
  perform pg_catalog.set_config('librum.preorder_write', '', true);

  return p_release_date;
end;
$$;

revoke all on function public.push_preorder_release_date_for(uuid, date, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.push_preorder_release_date_for(uuid, date, uuid) to service_role;

create or replace function public.push_preorder_release_date(p_book_id uuid, p_release_date date)
returns date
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
  return public.push_preorder_release_date_for(p_book_id, p_release_date, v_actor_id);
end;
$$;

-- create or replace keeps its grant: execute for authenticated only.

-- ------------------------------------------------------------
-- 3. The sale box for a Librum book
-- ------------------------------------------------------------
create function public.librum_book_sale_state(p_book_id uuid)
returns table (
  normal_price_all integer,
  earliest_first_day date,
  sale_price_all integer,
  first_day date,
  last_day date,
  set_by text,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.books b
      join public.librum_publisher_account a on a.profile_id = b.author_id
     where b.id = p_book_id
  ) then
    return;
  end if;
  return query select * from public.book_sale_state_for(p_book_id);
end;
$$;

revoke all on function public.librum_book_sale_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_book_sale_state(uuid) to service_role;

create function public.librum_set_book_sale(
  p_book_id uuid,
  p_sale_price_all integer,
  p_first_day date,
  p_last_day date,
  p_actor_id uuid
)
returns text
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
  if not exists (
    select 1 from public.books b
      join public.librum_publisher_account a on a.profile_id = b.author_id
     where b.id = p_book_id
  ) then
    return 'not_found';
  end if;
  return public.book_sale_save(p_book_id, p_sale_price_all, p_first_day, p_last_day, 'author', p_actor_id);
end;
$$;

revoke all on function public.librum_set_book_sale(uuid, integer, date, date, uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_set_book_sale(uuid, integer, date, date, uuid) to service_role;

create function public.librum_end_book_sale(p_book_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.books b
      join public.librum_publisher_account a on a.profile_id = b.author_id
     where b.id = p_book_id
  ) then
    return 'not_found';
  end if;
  return public.book_sale_end(p_book_id, 'author');
end;
$$;

revoke all on function public.librum_end_book_sale(uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_end_book_sale(uuid) to service_role;

-- ------------------------------------------------------------
-- 4. The Librum account is never suspended
-- ------------------------------------------------------------
create function public.refuse_librum_account_suspension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.librum_publisher_account a where a.profile_id = new.user_id) then
    raise exception 'the Librum account cannot be suspended'
      using errcode = 'LB542';
  end if;
  return new;
end;
$$;

revoke all on function public.refuse_librum_account_suspension() from public, anon, authenticated, service_role;

create trigger account_suspensions_refuse_librum_account
  before insert on public.account_suspensions
  for each row execute function public.refuse_librum_account_suspension();
