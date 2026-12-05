-- SF3N1 (audit AUDIT-SMALL-FIXES-r1 N1; Renato 2026-12-05 "r44x c"):
-- staff_set_book_sale refuses a book of the Librum account.
--
-- A Librum book's sale is set only in the Librum editor (sp1 a,
-- 2026-12-04): librum_set_book_sale saves it as the author's sale, so
-- that editor can change it later. The Admin > Books save action already
-- sends staff there instead (src/app/admin/(protected)/books/[id]/
-- sale-actions.ts), but staff_set_book_sale is granted to authenticated,
-- so an Owner or Admin calling it directly could still start a staff
-- sale on a Librum book that only an end could undo. Now the database
-- refuses it with 'not_found' (an answer the app already shows), before
-- any rule is checked and before anything is written.
--
-- Unchanged: staff_end_book_sale (ending any sale from Admin stays as it
-- was, sp1 a), the Librum editor functions, the author functions, every
-- grant (create or replace keeps them).
--
-- The book row is locked first, the same lock book_sale_save takes, so
-- the check and the save see the same book.

create or replace function public.staff_set_book_sale(
  p_book_id uuid,
  p_sale_price_all integer,
  p_first_day date,
  p_last_day date
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_result text;
begin
  if v_actor_id is null then
    raise exception 'not authenticated';
  end if;
  if not public.staff_has_permission('catalog.feature') then
    raise exception 'not authorized';
  end if;
  -- SF3N1 (migration 20261205140000): a Librum book's sale is set only
  -- in the Librum editor.
  if exists (
    select 1 from public.books b
      join public.librum_publisher_account a on a.profile_id = b.author_id
     where b.id = p_book_id
     for update of b
  ) then
    return 'not_found';
  end if;
  v_result := public.book_sale_save(p_book_id, p_sale_price_all, p_first_day, p_last_day, 'staff', v_actor_id);
  if v_result = 'ok' then
    insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata)
    values (v_actor_id, 'book.sale_set', 'books', p_book_id,
            pg_catalog.jsonb_build_object('sale_price_all', p_sale_price_all,
                                          'first_day', p_first_day, 'last_day', p_last_day));
  end if;
  return v_result;
end;
$$;
