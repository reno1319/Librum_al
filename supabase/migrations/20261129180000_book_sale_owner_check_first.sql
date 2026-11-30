-- Sale prices follow-up (Renato n3 b, then a "both sides", 2026-11-29).
--
-- book_sale_save checked the price and the days BEFORE whose sale it
-- is. So staff changing an author's sale with a bad price got
-- price_invalid or price_not_below instead of author_sale, and an
-- author changing a staff sale got them instead of staff_sale. Nothing
-- was ever saved either way; only the answer was wrong.
--
-- This moves the three price/day checks to just after the staff_sale
-- and author_sale checks. Nothing else changes: same arguments, same
-- answers in every other case, same locks (the current sale is read
-- `for update` as before, only now also when the price is bad), same
-- single write. `create or replace` keeps the owner and the grants;
-- the revoke below is the one of 20261128200000, repeated so the ACL
-- stays exactly "nobody" (only the four wrapper functions call it).
--
-- Rollback: supabase/tests/126_book_sale_owner_check_first.rollback.sql

create or replace function public.book_sale_save(
  p_book_id uuid,
  p_sale_price_all integer,
  p_first_day date,
  p_last_day date,
  p_as text,
  p_user uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book record;
  v_today date := (now() at time zone 'Europe/Tirane')::date;
  v_sale record;
  v_state record;
begin
  select b.id, b.status, b.price_all
    into v_book
    from public.books b
   where b.id = p_book_id
   for update;

  if v_book.id is null then
    return 'not_found';
  end if;
  if v_book.status <> 'published' then
    return 'not_published';
  end if;
  if v_book.price_all is null or v_book.price_all = 0 then
    return 'not_paid';
  end if;
  select s.id, s.first_day, s.set_by,
         now() >= (s.first_day::timestamp at time zone 'Europe/Tirane') as running
    into v_sale
    from public.book_sales s
   where s.book_id = p_book_id
     and s.ended_at is null
     and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
   order by s.created_at desc
   limit 1
   for update;

  if v_sale.id is not null and p_as = 'author' and v_sale.set_by = 'staff' then
    return 'staff_sale';
  end if;
  -- 1b (Renato 2026-11-28): staff never change an author's sale (it is
  -- the author's price and royalty); they may only end or cancel it.
  if v_sale.id is not null and p_as = 'staff' and v_sale.set_by = 'author' then
    return 'author_sale';
  end if;
  -- Whose sale it is comes first (Renato n3 b + a, 2026-11-29): someone
  -- who may not change this sale is told so, whatever price or days
  -- they typed.
  if p_sale_price_all is null or p_sale_price_all < 99 or p_sale_price_all > 100000 then
    return 'price_invalid';
  end if;
  if p_sale_price_all >= v_book.price_all then
    return 'price_not_below';
  end if;
  if p_first_day is null or p_last_day is null then
    return 'price_invalid';
  end if;

  if v_sale.id is not null and v_sale.running then
    -- A running sale keeps its first day; only the price and the last
    -- day change.
    if p_first_day <> v_sale.first_day then
      return 'first_day_past';
    end if;
    if p_last_day < v_today then
      return 'last_day_past';
    end if;
  else
    if p_first_day < v_today then
      return 'first_day_past';
    end if;
  end if;
  if p_last_day < p_first_day then
    return 'last_before_first';
  end if;
  if p_last_day - p_first_day > 29 then
    return 'too_long';
  end if;

  if v_sale.id is null or not v_sale.running then
    select * into v_state from public.book_sale_state_for(p_book_id);
    if p_first_day < v_state.earliest_first_day then
      return 'too_soon';
    end if;
  end if;

  if v_sale.id is null then
    insert into public.book_sales (book_id, sale_price_all, first_day, last_day, set_by, set_by_user)
    values (p_book_id, p_sale_price_all, p_first_day, p_last_day, p_as, p_user);
  else
    update public.book_sales
       set sale_price_all = p_sale_price_all,
           first_day = p_first_day,
           last_day = p_last_day,
           set_by = p_as,
           set_by_user = p_user,
           updated_at = now()
     where id = v_sale.id;
  end if;
  return 'ok';
end;
$$;

revoke all on function public.book_sale_save(uuid, integer, date, date, text, uuid) from public, anon, authenticated, service_role;
