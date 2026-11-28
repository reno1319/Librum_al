-- AMAZON BOOK PAGE P7a (item 1, "Ofertë"): a book's sale price.
-- Renato's answers 2026-11-28: bp12 b (the author in the book editor
-- and staff in Admin set a sale), bp13 a (no promo code during a sale),
-- bp14 a (build it now), bp15 a (below the normal price, at least 99
-- lek, at most 30 days), sp1 a (a reader who already opened the card
-- payment keeps the price they were shown: the existing frozen quote),
-- sp2 a (a sale starts only if the normal price has not changed in the
-- 30 days before its first day; the normal price can't change while a
-- sale is set), sp3 a (for books already live, the price counts from
-- the day the book went live), sp4 a (a first and a last day, whole
-- days in Tirana time), sp5 a (one sale per book at a time; the author
-- may end a staff sale early but not change it; staff change their
-- own sale and may only end or cancel an author's sale, 1b),
-- sp6 a (30 days at the normal price between two sales), sp7 a
-- (bundles keep their own price: nothing here touches them), sp8 a
-- (the cart's "Oferta mbaroi" note), sp9 a (only a published book).
--
-- WHAT CHANGES:
--   1. books.price_all_changed_at: when the normal price last changed.
--      Existing rows: the day the book went live (sp3 a), else its
--      creation time. From now on a BEFORE UPDATE trigger stamps it on
--      every change of price_all, and refuses the change (LB541) while
--      a sale is set (planned or on).
--   2. public.book_sales: one row per sale. RLS on, no grants to anon
--      or authenticated: readers see a sale only through public_books,
--      authors and staff only through the functions below.
--   3. public_books gets sale_price_all, sale_ends_on and
--      sale_last_ended_at as its LAST columns (create or replace keeps
--      every grant).
--   4. Functions (security definer, empty search_path):
--        book_sale_state(book)                 author: own book
--        set_book_sale(book, price, first, last)
--        end_book_sale(book)
--        staff_book_sale_state(book)           catalog.feature
--        staff_set_book_sale(book, price, first, last)
--        staff_end_book_sale(book)
--      Each answers one word (see src/lib/book-sale.ts SaleResult).
--      Staff changes are written to admin_audit_log.
--   5. create_book_checkout_intent() charges the sale price while a
--      sale is on, and refuses a promo code then
--      ('discount_not_applicable', before any change). Everything else
--      is the function of 20261027120000_discount_code_use_limit,
--      unchanged.
--
-- The royalty rate frozen at checkout is unchanged (8000 bps until the
-- POK build, BD2 1a); the display rule (50% under 199 lek of the price
-- paid) already follows the sale price.
--
-- Rollback: supabase/tests/125_book_sale_prices.rollback.sql.

-- ------------------------------------------------------------
-- 1. When the normal price last changed.
-- ------------------------------------------------------------
alter table public.books
  add column price_all_changed_at timestamptz;

update public.books
   set price_all_changed_at = coalesce(published_at, created_at);

alter table public.books
  alter column price_all_changed_at set default now(),
  alter column price_all_changed_at set not null;

comment on column public.books.price_all_changed_at is
  'When price_all last changed (books_price_all_sale_guard stamps it). Rows that existed before migration 20261128200000 start at published_at, else created_at. A sale may start only 30 days after it.';

-- ------------------------------------------------------------
-- 2. The sales.
-- ------------------------------------------------------------
create table public.book_sales (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  sale_price_all integer not null
    constraint book_sales_price_check check (sale_price_all between 99 and 100000),
  first_day date not null,
  last_day date not null,
  set_by text not null
    constraint book_sales_set_by_check check (set_by in ('author', 'staff')),
  -- Who saved it last. No foreign key: a sale outlives an account.
  set_by_user uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Ended early, or cancelled before its first day. null = runs to the
  -- midnight after last_day.
  ended_at timestamptz,
  ended_by text
    constraint book_sales_ended_by_check check (ended_by in ('author', 'staff')),
  constraint book_sales_days_check check (last_day >= first_day and last_day - first_day <= 29),
  constraint book_sales_ended_check check ((ended_at is null) = (ended_by is null))
);

create index book_sales_book_id_idx on public.book_sales (book_id, created_at desc);

alter table public.book_sales enable row level security;
revoke all on public.book_sales from public, anon, authenticated, service_role;
grant select on public.book_sales to service_role;

comment on table public.book_sales is
  'P7 sale prices. A sale runs from first_day 00:00 to the midnight after last_day, Europe/Tirane, unless ended_at comes first. Written only by set_book_sale/staff_set_book_sale and the end functions.';

-- ------------------------------------------------------------
-- 3. The normal price stays put while a sale is set (sp2 a), and every
--    change is stamped.
-- ------------------------------------------------------------
create function public.books_price_all_sale_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.price_all is distinct from old.price_all then
    if exists (
      select 1
        from public.book_sales s
       where s.book_id = new.id
         and s.ended_at is null
         and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
    ) then
      raise exception 'A book with a sale keeps its normal price until the sale ends.'
        using errcode = 'LB541';
    end if;
    new.price_all_changed_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.books_price_all_sale_guard() from public, anon, authenticated, service_role;

create trigger books_price_all_sale_guard
  before update of price_all on public.books
  for each row
  execute function public.books_price_all_sale_guard();

-- ------------------------------------------------------------
-- 4. public_books: three columns appended.
-- ------------------------------------------------------------
create or replace view public.public_books
  with (security_barrier)
as
  select b.id, b.title, b.subtitle, b.description, b.preview_text, b.keywords,
         b.isbn, b.language, b.publisher, b.edition, b.original_publication_date,
         b.genre, b.series_id, b.series_position, b.price_cents, b.cover_path,
         b.status, b.published_at, b.created_at, b.updated_at, b.price_all,
         b.librum_choice_at,
         -- BD15 P7: null on a public-domain edition without an editor
         -- mention, for every reader (its author too).
         b.public_pen_name_id as pen_name_id,
         b.original_author,
         b.categories, b.is_adult, b.reading_age_min, b.edition_number,
         b.pd_work_id, b.pd_editor_credit,
         -- BD16 P1 (migration 20261106120000): appended last.
         b.release_date,
         -- Upload notes C (migration 20261107120000): appended last.
         b.book_type,
         -- Upload notes D (migration 20261107140000): appended last.
         (select w.word_count
            from public.book_file_words w
           where w.book_id = b.id and w.file_path = b.file_path) as word_count,
         -- X19 (migration 20261121180000): appended last.
         b.original_title,
         -- LBN (migration 20261124190000): appended last.
         b.lbn,
         -- LR1 patch 2 (migration 20261125150000): appended last. A free
         -- classic (a public-domain edition) never qualifies.
         (b.only_on_librum and b.pd_work_id is null) as only_on_librum,
         -- P7 sale price (migration 20261128200000): appended last. The
         -- sale on now (Tirana days, not ended early, below the normal
         -- price, on a published book), else null; and when this book's
         -- latest sale that actually ran came to an end (the cart's
         -- "Oferta mbaroi" note, sp8 a).
         -- Scalar subqueries, like word_count, so the view stays a
         -- simple one-table view (its grant contract is unchanged).
         (select s.sale_price_all
            from public.book_sales s
           where s.book_id = b.id
             and b.status = 'published'
             and s.ended_at is null
             and now() >= (s.first_day::timestamp at time zone 'Europe/Tirane')
             and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
             and s.sale_price_all < b.price_all
           order by s.created_at desc
           limit 1) as sale_price_all,
         (select s.last_day
            from public.book_sales s
           where s.book_id = b.id
             and b.status = 'published'
             and s.ended_at is null
             and now() >= (s.first_day::timestamp at time zone 'Europe/Tirane')
             and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
             and s.sale_price_all < b.price_all
           order by s.created_at desc
           limit 1) as sale_ends_on,
         (select pg_catalog.max(least(coalesce(s.ended_at, 'infinity'::timestamptz),
                                      ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')))
            from public.book_sales s
           where s.book_id = b.id
             and coalesce(s.ended_at, 'infinity'::timestamptz) > (s.first_day::timestamp at time zone 'Europe/Tirane')
             and least(coalesce(s.ended_at, 'infinity'::timestamptz),
                       ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')) <= now()) as sale_last_ended_at
  from public.books b
  where public.book_is_publicly_listed(b)
     or b.author_id = auth.uid()
     or public.user_owns_book(b.id);

-- ------------------------------------------------------------
-- 5. Reading and writing a sale.
-- ------------------------------------------------------------

-- The shared state, for a book id the CALLER has already authorized.
-- Zero rows unless the book is published and paid. earliest_first_day
-- is the first day a NEW sale may have: today, or later by sp2 a (30
-- days after the last price change and after the book went live) and
-- sp6 a (30 days at the normal price after the last sale that ran).
create function public.book_sale_state_for(p_book_id uuid)
returns table (
  normal_price_all integer,
  earliest_first_day date,
  sale_price_all integer,
  first_day date,
  last_day date,
  set_by text,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select bk.id, bk.price_all, bk.price_all_changed_at, bk.published_at
      from public.books bk
     where bk.id = p_book_id
       and bk.status = 'published'
       and bk.price_all is not null
       and bk.price_all > 0
  ),
  today as (
    select (now() at time zone 'Europe/Tirane')::date as d
  ),
  last_ran as (
    -- The Tirana day after the last sale that actually ran ended.
    select pg_catalog.max(
             (least(coalesce(s.ended_at, 'infinity'::timestamptz),
                    ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane'))
              at time zone 'Europe/Tirane')::date
           ) as end_day
      from public.book_sales s
     where s.book_id = p_book_id
       and coalesce(s.ended_at, 'infinity'::timestamptz) > (s.first_day::timestamp at time zone 'Europe/Tirane')
       and least(coalesce(s.ended_at, 'infinity'::timestamptz),
                 ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')) <= now()
  ),
  current_sale as (
    select s.sale_price_all, s.first_day, s.last_day, s.set_by,
           case when now() >= (s.first_day::timestamp at time zone 'Europe/Tirane') then 'on' else 'planned' end as status
      from public.book_sales s
     where s.book_id = p_book_id
       and s.ended_at is null
       and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
     order by s.created_at desc
     limit 1
  )
  select b.price_all,
         greatest(
           (select d from today),
           (b.price_all_changed_at at time zone 'Europe/Tirane')::date + 30,
           coalesce((b.published_at at time zone 'Europe/Tirane')::date + 30, (select d from today)),
           coalesce((select end_day from last_ran) + 30, (select d from today))
         ),
         cs.sale_price_all, cs.first_day, cs.last_day, cs.set_by, cs.status
    from b
    left join current_sale cs on true;
$$;

revoke all on function public.book_sale_state_for(uuid) from public, anon, authenticated, service_role;

create function public.book_sale_state(p_book_id uuid)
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
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.books b where b.id = p_book_id and b.author_id = auth.uid()) then
    return;
  end if;
  return query select * from public.book_sale_state_for(p_book_id);
end;
$$;

revoke all on function public.book_sale_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.book_sale_state(uuid) to authenticated;

create function public.staff_book_sale_state(p_book_id uuid)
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
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.staff_has_permission('catalog.feature') then
    raise exception 'not authorized';
  end if;
  return query select * from public.book_sale_state_for(p_book_id);
end;
$$;

revoke all on function public.staff_book_sale_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.staff_book_sale_state(uuid) to authenticated;

-- Saves a new sale or changes the one set, for an ALREADY AUTHORIZED
-- caller. p_as is 'author' or 'staff'. Every rule is checked here, with
-- the book row locked so two saves can't both pass.
create function public.book_sale_save(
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
  if p_sale_price_all is null or p_sale_price_all < 99 or p_sale_price_all > 100000 then
    return 'price_invalid';
  end if;
  if p_sale_price_all >= v_book.price_all then
    return 'price_not_below';
  end if;
  if p_first_day is null or p_last_day is null then
    return 'price_invalid';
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

-- Ends the sale set (running: ends now; planned: cancelled).
create function public.book_sale_end(p_book_id uuid, p_as text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform 1 from public.books b where b.id = p_book_id for update;
  update public.book_sales s
     set ended_at = now(), ended_by = p_as, updated_at = now()
   where s.book_id = p_book_id
     and s.ended_at is null
     and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
  returning s.id into v_id;
  return case when v_id is null then 'no_sale' else 'ok' end;
end;
$$;

revoke all on function public.book_sale_end(uuid, text) from public, anon, authenticated, service_role;

create function public.set_book_sale(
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
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.books b where b.id = p_book_id and b.author_id = auth.uid()) then
    return 'not_found';
  end if;
  return public.book_sale_save(p_book_id, p_sale_price_all, p_first_day, p_last_day, 'author', auth.uid());
end;
$$;

revoke all on function public.set_book_sale(uuid, integer, date, date) from public, anon, authenticated, service_role;
grant execute on function public.set_book_sale(uuid, integer, date, date) to authenticated;

create function public.end_book_sale(p_book_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.books b where b.id = p_book_id and b.author_id = auth.uid()) then
    return 'not_found';
  end if;
  return public.book_sale_end(p_book_id, 'author');
end;
$$;

revoke all on function public.end_book_sale(uuid) from public, anon, authenticated, service_role;
grant execute on function public.end_book_sale(uuid) to authenticated;

create function public.staff_set_book_sale(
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

revoke all on function public.staff_set_book_sale(uuid, integer, date, date) from public, anon, authenticated, service_role;
grant execute on function public.staff_set_book_sale(uuid, integer, date, date) to authenticated;

create function public.staff_end_book_sale(p_book_id uuid)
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
  v_result := public.book_sale_end(p_book_id, 'staff');
  if v_result = 'ok' then
    insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata)
    values (v_actor_id, 'book.sale_ended', 'books', p_book_id, '{}'::jsonb);
  end if;
  return v_result;
end;
$$;

revoke all on function public.staff_end_book_sale(uuid) from public, anon, authenticated, service_role;
grant execute on function public.staff_end_book_sale(uuid) to authenticated;

-- ------------------------------------------------------------
-- 6. Checkout charges the sale price (and takes no code during one).
-- ------------------------------------------------------------
create or replace function public.create_book_checkout_intent(
  book_id uuid,
  p_discount_code text default null,
  p_accept_existing_quote boolean default false,
  p_expected_intent_id uuid default null
)
returns table (
  intent_id uuid,
  price_cents_at_checkout integer,
  discount_code_id uuid,
  expires_at timestamptz,
  quote_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- ALL-CHECKOUT-1: the transaction regime, the currency and the
  -- author's royalty rate are FACTS OF THIS PLATFORM, not arguments.
  -- They were parameters granted to `authenticated`, which meant a
  -- direct Data API caller chose them: a legacy/USD intent, or an
  -- author royalty of 0 bps (the author earns nothing) or 10000 bps
  -- (Librum earns nothing). The surface is removed rather than
  -- guarded, so there is no value left to validate and no legacy value
  -- left to reject.
  v_regime constant text := 'librum_ledger_v1';
  v_currency constant text := 'ALL';
  v_royalty_rate_bps constant integer := 8000;
  -- The floor is on the amount CHARGED, in minor units: 99,00 ALL.
  -- It mirrors MINIMUM_PAID_CATALOG_PRICE_ALL (99) in
  -- src/lib/catalog-price.ts, times the 100 minor units in one lek.
  -- A discount that lands below it is REJECTED, never clamped -- see
  -- the discount block below for why clamping is a defect and not a
  -- policy.
  v_minimum_paid_minor constant integer := 9900;
  v_reader_id uuid;
  v_book record;
  v_discount record;
  -- ALL-CHECKOUT-1: renamed from v_price_cents. This holds integer
  -- MINOR UNITS of ALL (100 per lek); the old name is now a lie.
  v_price_minor integer;
  v_discount_code_id uuid;
  v_expires_at timestamptz;
  v_intent_id uuid;
  v_candidate_id uuid;
  v_candidate record;
  v_map record;
  v_attempt text;
  v_economics_match boolean;
  v_supersede_reason text;
  v_rows integer;
  v_superseded_recently integer;
  v_rate_checked boolean := false;
  -- P7 (item 1): the sale on now, if any (null = none).
  v_sale_price_all integer;
begin
  v_reader_id := auth.uid();
  if v_reader_id is null then
    raise exception 'not authenticated';
  end if;

  -- The advisory lock is taken FIRST and covers everything below,
  -- including the supersessions and the rate count. Unlike the two
  -- finalization paths this function needs no pre-read: its key comes
  -- from auth.uid() and its own book_id argument, neither of which any
  -- row can invalidate.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_reader_id::text),
    pg_catalog.hashtext(create_book_checkout_intent.book_id::text)
  );

  -- Checked on EVERY path now, reuse included -- see note 1 above.
  --
  -- ALL-CHECKOUT-1: price_all, never price_cents. books.price_cents is
  -- the legacy USD catalog column and is no longer read here at all --
  -- deriving an ALL amount from it would be a silent, unrecorded
  -- currency conversion at a rate nobody chose.
  select b.id, b.title, b.price_all, b.status, b.author_id
  into v_book
  from public.books b
  where b.id = create_book_checkout_intent.book_id;

  -- ALL-CHECKOUT-1: two new causes join the existing three under the
  -- SAME generic message, deliberately. `price_all is null` means the
  -- book has no ALL price yet, so it is not purchasable -- it is never
  -- inferred as free and never falls back to price_cents.
  -- `price_all = 0` means the book IS free, and a free book is
  -- acquired through getFreeBook, never through a paid checkout
  -- intent. One message for all five: a distinct message per cause
  -- would turn this RPC into an enumeration oracle over unpublished
  -- and unpriced titles, and the existing posture here is already a
  -- single generic raise.
  if v_book.id is null
     or v_book.status <> 'published'
     or v_book.author_id = v_reader_id
     or v_book.price_all is null
     or v_book.price_all = 0 then
    raise exception 'book not available for purchase';
  end if;

  -- LAUNCH-1 P1-7A correction: the same canonical ownership predicate
  -- everything else uses. A reader whose only purchase of this book is
  -- disputed-and-lost may legitimately start a fresh checkout; a reader
  -- with an open, won, warning/inquiry, 'prevented', or unrecognized-
  -- status dispute is still correctly refused.
  if public.user_owns_book(create_book_checkout_intent.book_id) then
    raise exception 'reader already owns this book';
  end if;

  -- The CURRENT economics for THIS request. Derived server-side, never
  -- from a caller-supplied price.
  --
  -- ALL-CHECKOUT-1: this multiplication is THE ONE conversion boundary
  -- between the whole-lek catalog and minor-unit transaction
  -- accounting. books.price_all is a whole number of lek (0, or
  -- 99..100000, by CHECK); everything downstream of this line is
  -- integer minor units. There is no other place in the database where
  -- a catalog price becomes a transaction amount.
  v_price_minor := v_book.price_all * 100;
  v_discount_code_id := null;

  -- P7 (Amazon book page item 1, migration 20261128200000): while a
  -- sale is on (its first day 00:00 to the midnight after its last day,
  -- Tirana time, and not ended early) the reader pays the sale price.
  -- Read here, inside the same transaction that freezes the intent, so
  -- the page can never set the charge. A sale below the normal price
  -- only (the table and set_book_sale guarantee it; re-checked here).
  -- sp1 a: an intent already frozen at the sale price keeps it; that is
  -- the existing quote logic below, unchanged.
  select s.sale_price_all
  into v_sale_price_all
  from public.book_sales s
  where s.book_id = create_book_checkout_intent.book_id
    and s.ended_at is null
    and now() >= (s.first_day::timestamp at time zone 'Europe/Tirane')
    and now() < ((s.last_day + 1)::timestamp at time zone 'Europe/Tirane')
    and s.sale_price_all < v_book.price_all
  order by s.created_at desc
  limit 1;

  if v_sale_price_all is not null then
    v_price_minor := v_sale_price_all * 100;
  end if;

  -- bp13 a: no promo code while a sale is on. Refused the same typed
  -- way as any code that does not apply, BEFORE any mutation.
  if v_sale_price_all is not null
     and p_discount_code is not null
     and pg_catalog.length(pg_catalog.btrim(p_discount_code)) > 0 then
    return query
    select null::uuid, null::integer, null::uuid, null::timestamptz, 'discount_not_applicable'::text;
    return;
  end if;

  if p_discount_code is not null and pg_catalog.length(pg_catalog.btrim(p_discount_code)) > 0 then
    select d.id, d.percent_off, d.amount_off_cents, d.amount_off_all, d.max_uses
    into v_discount
    from public.discount_codes d
    where d.book_id = create_book_checkout_intent.book_id
      and d.code = pg_catalog.upper(pg_catalog.btrim(p_discount_code))
      and d.active = true
      and (d.expires_at is null or d.expires_at > now())
    limit 1;

    -- DISCOUNT-LIMIT-1: a code with max_uses is refused once its uses
    -- reach the limit. A use is an intent carrying this code that is
    -- completed (paid; a refund does not give the use back) or still
    -- open (not superseded, not expired), so a use is held from the
    -- moment checkout starts and the limit is never passed. The
    -- reader's OWN open intents for this book are not counted: the
    -- reuse path returns one of them, and a new mint supersedes them.
    --
    -- The code's row is locked first, so two readers checking out with
    -- the last use cannot both see it free: the second waits, then
    -- counts the first one's committed intent. Unlimited codes take no
    -- lock. Refused BEFORE the first mutation, like the rejections
    -- below, and never by falling back to the full price.
    if v_discount.id is not null and v_discount.max_uses is not null then
      perform 1
      from public.discount_codes d
      where d.id = v_discount.id
      for update;

      if (select pg_catalog.count(*)
          from public.book_checkout_intents i
          where i.discount_code_id = v_discount.id
            and (i.completed_at is not null
                 or (i.superseded_at is null
                     and i.expires_at > now()
                     and i.reader_id is distinct from v_reader_id)))
         >= v_discount.max_uses then
        return query select null::uuid, null::integer, null::uuid,
                            null::timestamptz, 'discount_used_up'::text;
        return;
      end if;
    end if;

    -- ALL-CHECKOUT-1: the greatest(..., 50) clamp is DELETED, and
    -- deliberately not retuned to 9900. A clamp answers "the discounted
    -- price is below the floor" by raising the reader's price back UP to
    -- the floor -- so a book priced below the clamp charges MORE with a
    -- valid code than without one, which is the opposite of what a
    -- discount code means and what the reader was shown. The arithmetic
    -- is computed exactly and an out-of-range result is REJECTED with a
    -- typed status instead.
    if v_discount.id is not null then
      if v_discount.percent_off is not null then
        -- EXACT, with no rounding rule in play: the stored minor-unit
        -- price is always price_all * 100, so
        --   price_all * 100 * (100 - p) / 100  ==  price_all * (100 - p)
        -- identically, for every integer price_all and every integer
        -- percent_off. percent_off is `integer check (between 1 and 100)`
        -- and price_all is `integer`, so the product is an integer number
        -- of minor units by construction. Do NOT reintroduce round() or
        -- a numeric cast here: they would be no-ops that invite a future
        -- reader to believe a rounding policy exists.
        v_price_minor := v_book.price_all * (100 - v_discount.percent_off);
      elsif v_discount.amount_off_all is not null then
        -- Also exact: both operands are whole lek, so the result is a
        -- whole number of lek expressed in minor units. It may be zero
        -- or negative; the floor check below is what rejects that.
        v_price_minor := (v_book.price_all - v_discount.amount_off_all) * 100;
      else
        -- A legacy amount_off_cents code: USD semantics, created under
        -- the Stripe Connect regime. It is NEVER applied to an ALL
        -- checkout -- its number is not an amount of lek -- and it is
        -- never silently ignored either, because ignoring it would
        -- charge the reader the FULL price on a call in which they
        -- supplied a code the database still considers active.
        return query select null::uuid, null::integer, null::uuid,
                            null::timestamptz, 'discount_not_applicable'::text;
        return;
      end if;

      if v_price_minor < v_minimum_paid_minor then
        return query select null::uuid, null::integer, null::uuid,
                            null::timestamptz, 'discount_below_minimum'::text;
        return;
      end if;

      v_discount_code_id := v_discount.id;
    end if;
  end if;

  -- Both rejections above return BEFORE the first mutation of this
  -- call -- before the accept path's row locks, before any
  -- supersession, before the mapping retirement and before the INSERT.
  -- Nothing is superseded, nothing is minted, no mapping row is
  -- touched. That is the same placement supersession_rate_limited
  -- already uses, and both are TYPED statuses rather than exceptions:
  -- no caller should ever parse exception text.

  -- ----------------------------------------------------------
  -- The deliberate accept path.
  --
  -- It resumes ONLY the exact intent the reader was shown and clicked to
  -- accept. It never selects another intent, never supersedes, and never
  -- mints -- including after the accepted quote has expired, where
  -- retiring and minting would charge a DIFFERENT amount than the one
  -- they just confirmed, which is the precise harm the conflict notice
  -- exists to prevent.
  -- ----------------------------------------------------------
  if coalesce(p_accept_existing_quote, false) then
    select i.id, i.price_cents_at_checkout, i.discount_code_id, i.expires_at
    into v_candidate
    from public.book_checkout_intents i
    where i.book_id = create_book_checkout_intent.book_id
      and i.reader_id = v_reader_id
      and i.fulfilled_at is null
      and i.completed_at is null
      and i.superseded_at is null
      and i.expires_at > now()
      and i.stripe_checkout_session_id is null
      and i.stripe_payment_intent_id is null
    order by i.created_at desc
    limit 1
    for update;

    if p_expected_intent_id is not null and v_candidate.id = p_expected_intent_id then
      return query
      select v_candidate.id, v_candidate.price_cents_at_checkout,
             v_candidate.discount_code_id, v_candidate.expires_at, 'reused'::text;
      return;
    end if;

    return query
    select null::uuid, null::integer, null::uuid, null::timestamptz, 'expected_intent_changed'::text;
    return;
  end if;

  -- ----------------------------------------------------------
  -- The ordinary path. Candidates newest-first; every check for a
  -- candidate precedes every mutation for it, with both its rows already
  -- locked.
  -- ----------------------------------------------------------
  for v_candidate_id in
    select i.id
    from public.book_checkout_intents i
    where i.book_id = create_book_checkout_intent.book_id
      and i.reader_id = v_reader_id
      and i.fulfilled_at is null
      and i.completed_at is null
      and i.superseded_at is null
    order by i.created_at desc
  loop
    select i.* into v_candidate
    from public.book_checkout_intents i
    where i.id = v_candidate_id
    for update;

    -- Re-asserted under the row lock rather than trusted from the
    -- unlocked id scan above.
    if v_candidate.id is null
       or v_candidate.fulfilled_at is not null
       or v_candidate.completed_at is not null
       or v_candidate.superseded_at is not null then
      continue;
    end if;

    -- A Stripe-bound quote is NEVER superseded: its session may still be
    -- payable and this code can no longer reach Stripe to find out. It
    -- has to drain or expire operationally.
    if v_candidate.stripe_checkout_session_id is not null
       or v_candidate.stripe_payment_intent_id is not null then
      return query
      select v_candidate.id, v_candidate.price_cents_at_checkout,
             v_candidate.discount_code_id, v_candidate.expires_at, 'blocked_legacy_attempt'::text;
      return;
    end if;

    select m.* into v_map
    from public.pok_book_checkout_orders m
    where m.intent_id = v_candidate.id
    for update;

    -- Local attempt classification, from the mapping row ALONE. No
    -- provider call, and no local timestamp is ever allowed to decide
    -- anything about an attempt whose order id was recorded.
    if v_map.intent_id is null then
      v_attempt := 'absent';
    elsif v_map.state = 'retired' then
      v_attempt := 'terminal';
    elsif v_map.provider_order_id is null
          and coalesce(v_map.provider_window_ends_at, v_map.created_at + interval '30 minutes')
              + interval '2 minutes' < now() then
      -- Id-less: no checkout URL was ever disclosed, so this attempt was
      -- never payable by anyone, and the window we ourselves requested
      -- has closed.
      v_attempt := 'never_payable';
    else
      v_attempt := 'possibly_live';
    end if;

    -- ALL-CHECKOUT-1: the regime, currency and royalty rate compared
    -- here are this function's own constants, not caller arguments. A
    -- legacy/USD predecessor therefore never matches a new ALL quote's
    -- economics, which is correct: it is a quote in a different
    -- currency under a different regime.
    v_economics_match :=
      v_candidate.price_cents_at_checkout = v_price_minor
      and v_candidate.discount_code_id is not distinct from v_discount_code_id
      and v_candidate.regime is not distinct from v_regime
      and v_candidate.currency is not distinct from v_currency
      and v_candidate.royalty_rate_bps is not distinct from v_royalty_rate_bps;

    if v_candidate.expires_at <= now() then
      -- LOCAL expiry is not PROVIDER expiry. An attempt with a recorded
      -- order id needs an authenticated retrieval before it can be
      -- retired, whatever this intent's own clock says.
      if v_attempt = 'possibly_live' then
        return query
        select v_candidate.id, v_candidate.price_cents_at_checkout,
               v_candidate.discount_code_id, v_candidate.expires_at,
               'blocked_expired_attempt_unresolved'::text;
        return;
      end if;
      v_supersede_reason := case when v_attempt = 'never_payable'
                                 then 'provider_attempt_retired'
                                 else 'intent_expired' end;

    elsif v_economics_match then
      if v_attempt <> 'never_payable' then
        return query
        select v_candidate.id, v_candidate.price_cents_at_checkout,
               v_candidate.discount_code_id, v_candidate.expires_at, 'reused'::text;
        return;
      end if;
      v_supersede_reason := 'provider_attempt_retired';

    else
      if v_attempt = 'possibly_live' then
        return query
        select v_candidate.id, v_candidate.price_cents_at_checkout,
               v_candidate.discount_code_id, v_candidate.expires_at,
               'conflict_attempt_unresolved'::text;
        return;
      end if;
      v_supersede_reason := case when v_attempt = 'never_payable'
                                 then 'provider_attempt_retired'
                                 else 'quote_stale' end;
    end if;

    -- TEMPORARY DEFENCE ONLY, and framed honestly: a per-reader,
    -- per-book supersession cap. It is not abuse prevention and does
    -- nothing against a caller spreading inserts across many books or
    -- many accounts -- broader account-level and API rate limiting stays
    -- outside this repair. What it does bound is the one genuinely new
    -- vector this function opens: a direct caller alternating
    -- p_discount_code between null and a valid code flips the economic
    -- comparison on every call, and each flip would otherwise be an
    -- unbounded supersede-and-mint.
    --
    -- Counted AFTER the advisory lock, so concurrent calls for the same
    -- (reader, book) serialise and cannot both pass; that is also exactly
    -- why it is scoped per reader+book, since the advisory lock is
    -- (reader, book) and any broader counter could not be made race-free
    -- without a different locking scheme.
    --
    -- Checked before the FIRST mutation of this call, so the limited
    -- outcome leaves nothing changed. A TYPED status, never an exception:
    -- no caller should ever parse exception text.
    if not v_rate_checked then
      select count(*) into v_superseded_recently
      from public.book_checkout_intents i
      where i.reader_id = v_reader_id
        and i.book_id = create_book_checkout_intent.book_id
        and i.superseded_at is not null
        and i.superseded_at > now() - interval '1 hour';

      if v_superseded_recently >= 20 then
        return query
        select null::uuid, null::integer, null::uuid, null::timestamptz,
               'supersession_rate_limited'::text;
        return;
      end if;
      v_rate_checked := true;
    end if;

    -- The id-less elapsed mapping is retired in the SAME transaction as
    -- the supersede and the mint, under the same advisory lock, with both
    -- rows already locked. A creating/needs_reconciliation mapping can
    -- therefore never remain attached to a newly superseded intent.
    if v_attempt = 'never_payable' then
      update public.pok_book_checkout_orders m
         set state = 'retired',
             retired_at = now(),
             retired_reason = 'provider_window_elapsed_no_order_id'
       where m.intent_id = v_candidate.id
         and m.provider_order_id is null
         and m.state in ('creating', 'needs_reconciliation');
      get diagnostics v_rows = row_count;
      if v_rows <> 1 then
        -- Every row was locked before the decision, so a zero-row CAS is
        -- an invariant violation, not a race. The raise IS the typed
        -- signal: it rolls the whole transaction back, so nothing partial
        -- survives.
        raise exception
          'create_book_checkout_intent: mapping changed under lock (intent %)', v_candidate.id;
      end if;
    end if;

    update public.book_checkout_intents i
       set superseded_at = now(),
           superseded_reason = v_supersede_reason
     where i.id = v_candidate.id;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception
        'create_book_checkout_intent: intent changed under lock (intent %)', v_candidate.id;
    end if;
  end loop;

  v_expires_at := now() + interval '23 hours';

  insert into public.book_checkout_intents (
    book_id, reader_id, book_title, price_cents_at_checkout, discount_code_id, expires_at,
    regime, currency, royalty_rate_bps
  ) values (
    create_book_checkout_intent.book_id, v_reader_id, v_book.title, v_price_minor, v_discount_code_id, v_expires_at,
    v_regime, v_currency, v_royalty_rate_bps
  )
  returning id into v_intent_id;

  return query
  select v_intent_id, v_price_minor, v_discount_code_id, v_expires_at, 'minted'::text;
end;
$$;
