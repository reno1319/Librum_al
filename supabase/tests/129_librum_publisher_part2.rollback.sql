-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for PUB build 1 part 2
-- (supabase/migrations/20261204170000_librum_publisher_part2.sql).
-- Puts back record_librum_staff_action (part 1's list) and
-- push_preorder_release_date exactly as before (create or replace keeps
-- their grants), then drops the trigger and the new functions.
-- Data lost: none. Audit rows with the new action names and sales set
-- on Librum books stay. The app change that goes with it (Librum books'
-- live edits, sales, pre-orders, take-off and delete in Admin) must be
-- reverted first, or its calls fail.

begin;

drop trigger account_suspensions_refuse_librum_account on public.account_suspensions;
drop function public.refuse_librum_account_suspension();

drop function public.librum_end_book_sale(uuid);
drop function public.librum_set_book_sale(uuid, integer, date, date, uuid);
drop function public.librum_book_sale_state(uuid);

create or replace function public.push_preorder_release_date(p_book_id uuid, p_release_date date)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_book record;
begin
  v_actor_id := auth.uid();
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;

  select bo.id, bo.author_id, bo.status, bo.release_date, bo.preorder_slip_used
    into v_book
    from public.books bo
   where bo.id = p_book_id
     for update;
  if not found or v_book.author_id is distinct from v_actor_id then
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

drop function public.push_preorder_release_date_for(uuid, date, uuid);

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


commit;
