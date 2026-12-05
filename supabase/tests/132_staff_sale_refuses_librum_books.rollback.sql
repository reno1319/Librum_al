-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for SF3N1
-- (supabase/migrations/20261205140000_staff_sale_refuses_librum_books.sql).
-- Puts staff_set_book_sale back exactly as migration 20261128200000 made
-- it (create or replace keeps its grant). No data is touched. Afterwards
-- an Owner or Admin calling it directly can again set a staff sale on a
-- Librum book; the Admin > Books page still sends them to the Librum
-- editor.

begin;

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

commit;
