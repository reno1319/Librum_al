-- PUB build 2 fixes (audit AUDIT-PUBBUILD2-r1 M-1, L4, L5, L6; Renato
-- 2026-12-05 "fx2 a", fx1 a, fx2 b, fx3 a, fx4 a, fx5 a).
--
-- 1. (M-1, fx1 a) Every sale of a Librum book is stamped, when it
--    happens, with the author whose name the book had and the share in
--    force at that moment: librum_author_sale_credits. Moving a name to
--    another author, taking it off, or changing a book's author name
--    only changes who gets LATER sales; a stamped sale never moves and
--    its share never changes. librum_author_sales reads the stamps.
-- 2. (fx2 b) A sale made while its book's name belonged to nobody is
--    left unstamped; when a name is next given to an author, the
--    unstamped sales of the books under that name join that author,
--    priced at that author's share on each sale's day (0 if none yet).
--    After that they never move.
-- 3. An author with stamped sales can't be removed (LBA05), so no
--    sales history is ever lost.
-- 4. (L4, fx3 a) The request page sends at most 20 links in 24 hours
--    across all authors (silent above that, like the per-author limit).
--    Staff "Send link" is never capped.
-- 5. (L5, fx4 a) Saving a new email for an author turns off every link
--    sent before.
-- 6. (L6, fx5 a) A new link no longer turns off the older ones when it
--    is made. The app calls librum_author_link_settle after the email:
--    sent -> the older links stop; not sent -> the new link is deleted
--    and the older ones keep working.
--
-- A purchase row can be rewritten as a new sale (a free copy later
-- bought, a refunded copy bought again: the same row, a new amount or
-- payment). That counts as a new sale at the time of the rewrite and is
-- stamped again; a refund or any other change to the row is not.
--
-- Nothing here is readable or writable by anon or authenticated.
-- Rollback: supabase/tests/131_librum_author_sales_fixes.rollback.sql

-- ------------------------------------------------------------
-- 1. The stamps
-- ------------------------------------------------------------
-- how: 'sale' (stamped when sold), 'name_linked' (an unstamped sale that
-- joined the author when the name was given, fx2 b), 'existing' (sales
-- made before this migration, stamped by it from the names as they are
-- now). sold_at: the moment whose share applies.
create table public.librum_author_sale_credits (
  purchase_id uuid primary key references public.purchases(id) on delete cascade,
  librum_author_id uuid not null references public.librum_authors(id) on delete restrict,
  share_bps integer not null
    constraint librum_author_sale_credits_share_bps_check check (share_bps between 0 and 10000),
  sold_at timestamptz not null,
  credited_at timestamptz not null default now(),
  how text not null
    constraint librum_author_sale_credits_how_check check (how in ('sale', 'name_linked', 'existing'))
);

create index librum_author_sale_credits_author_idx on public.librum_author_sale_credits (librum_author_id);
alter table public.librum_author_sale_credits enable row level security;
revoke all on table public.librum_author_sale_credits from public, anon, authenticated, service_role;
grant select on table public.librum_author_sale_credits to service_role;

-- The share of one author at one moment: the newest with effective_from
-- at or before it, 0 before any.
create function public.librum_author_share_at(p_librum_author_id uuid, p_at timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select sh.share_bps from public.librum_author_shares sh
     where sh.librum_author_id = p_librum_author_id and sh.effective_from <= p_at
     order by sh.effective_from desc
     limit 1), 0);
$$;

revoke all on function public.librum_author_share_at(uuid, timestamptz) from public, anon, authenticated, service_role;

-- Stamps a sale as it is saved. The book's name row is locked (key
-- share) before the name's author is read, and librum_author_name_link /
-- _unlink lock it for update, so a sale saved while a name is being given
-- or taken off is either stamped by this trigger or found unstamped by
-- name_link, never lost between the two.
create function public.librum_author_credit_purchase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pen uuid;
  v_author uuid;
  v_at timestamptz;
begin
  if tg_op = 'UPDATE' and not (
       new.book_id is distinct from old.book_id
    or new.amount_cents is distinct from old.amount_cents
    or new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id
    or new.stripe_checkout_session_id is distinct from old.stripe_checkout_session_id
    or (old.refunded_at is not null and new.refunded_at is null)
  ) then
    return null;
  end if;

  v_at := case when tg_op = 'INSERT' then new.created_at else pg_catalog.now() end;

  if tg_op = 'UPDATE' then
    delete from public.librum_author_sale_credits c where c.purchase_id = new.id;
  end if;

  select b.pen_name_id into v_pen
    from public.books b
    join public.librum_publisher_account a on a.profile_id = b.author_id
   where b.id = new.book_id;
  if v_pen is null then
    return null;
  end if;

  perform 1 from public.pen_names pn where pn.id = v_pen for key share;
  select ln.librum_author_id into v_author from public.librum_author_names ln where ln.pen_name_id = v_pen;
  if v_author is null then
    return null;
  end if;

  insert into public.librum_author_sale_credits (purchase_id, librum_author_id, share_bps, sold_at, how)
  values (new.id, v_author, public.librum_author_share_at(v_author, v_at), v_at, 'sale')
  on conflict (purchase_id) do nothing;
  return null;
end;
$$;

revoke all on function public.librum_author_credit_purchase() from public, anon, authenticated, service_role;

create trigger purchases_librum_author_credit
  after insert or update on public.purchases
  for each row
  execute function public.librum_author_credit_purchase();

-- Sales made before this migration: stamped from the names as they are
-- now (what the sales page showed until now), at the share of their day.
insert into public.librum_author_sale_credits (purchase_id, librum_author_id, share_bps, sold_at, how)
select p.id, ln.librum_author_id, public.librum_author_share_at(ln.librum_author_id, p.created_at), p.created_at, 'existing'
  from public.purchases p
  join public.books b on b.id = p.book_id
  join public.librum_publisher_account a on a.profile_id = b.author_id
  join public.librum_author_names ln on ln.pen_name_id = b.pen_name_id;

-- ------------------------------------------------------------
-- 2. Names: unstamped sales join the author a name is given to
-- ------------------------------------------------------------
create or replace function public.librum_author_name_link(p_actor_id uuid, p_librum_author_id uuid, p_pen_name_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_claimed integer;
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  -- Lock order (audit PUBBUILD2-FIX r1 F-1): the name first, then the
  -- author, the same order a sale's stamp takes them (the trigger locks
  -- the book's name, then the stamp's foreign key locks the author FOR
  -- KEY SHARE). The author is locked FOR NO KEY UPDATE, which a sale's
  -- key-share lock never waits for, so a purchase saving several books
  -- under several names can't deadlock with this; it still waits for
  -- librum_author_remove (FOR UPDATE). Sales being saved for this name
  -- wait, or are seen below.
  perform 1 from public.pen_names pn where pn.id = p_pen_name_id for update;
  perform 1 from public.librum_authors la where la.id = p_librum_author_id for no key update;
  if not found then
    raise exception 'no author for this id';
  end if;
  -- Only one of the Librum account's own names, never its "Librum" name.
  if not exists (
    select 1 from public.pen_names pn
      join public.librum_publisher_account a on a.profile_id = pn.author_id
     where pn.id = p_pen_name_id and not pn.is_default
  ) then
    raise exception 'not a Librum author name';
  end if;
  select ln.librum_author_id into v_owner from public.librum_author_names ln where ln.pen_name_id = p_pen_name_id for update;
  if found then
    if v_owner = p_librum_author_id then
      return;
    end if;
    raise exception 'LBA03 name belongs to another author';
  end if;
  insert into public.librum_author_names (pen_name_id, librum_author_id) values (p_pen_name_id, p_librum_author_id);

  -- fx2 b: unstamped sales of the books under this name join this author.
  insert into public.librum_author_sale_credits (purchase_id, librum_author_id, share_bps, sold_at, how)
  select p.id, p_librum_author_id, public.librum_author_share_at(p_librum_author_id, p.created_at), p.created_at, 'name_linked'
    from public.purchases p
    join public.books b on b.id = p.book_id
    join public.librum_publisher_account a on a.profile_id = b.author_id
   where b.pen_name_id = p_pen_name_id
     and not exists (select 1 from public.librum_author_sale_credits c where c.purchase_id = p.id)
  on conflict (purchase_id) do nothing;
  get diagnostics v_claimed = row_count;

  perform public.librum_author_audit(p_actor_id, 'librum.contract_name_linked', p_librum_author_id,
    jsonb_build_object('pen_name_id', p_pen_name_id, 'earlier_sales_joined', v_claimed));
exception
  when unique_violation then
    raise exception 'LBA03 name belongs to another author';
end;
$$;

create or replace function public.librum_author_name_unlink(p_actor_id uuid, p_librum_author_id uuid, p_pen_name_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  -- Sales being saved for this name finish first (and stay this
  -- author's) or wait and find the name free.
  perform 1 from public.pen_names pn where pn.id = p_pen_name_id for update;
  delete from public.librum_author_names ln
   where ln.pen_name_id = p_pen_name_id and ln.librum_author_id = p_librum_author_id;
  if not found then
    raise exception 'name not on this author';
  end if;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_name_unlinked', p_librum_author_id,
    jsonb_build_object('pen_name_id', p_pen_name_id));
end;
$$;

create or replace function public.librum_author_remove(p_actor_id uuid, p_librum_author_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  select la.name into v_name from public.librum_authors la where la.id = p_librum_author_id for update;
  if not found then
    raise exception 'no author for this id';
  end if;
  if exists (select 1 from public.librum_author_names ln where ln.librum_author_id = p_librum_author_id) then
    raise exception 'LBA04 author still has names';
  end if;
  -- Their sales history is kept for ever.
  if exists (select 1 from public.librum_author_sale_credits c where c.librum_author_id = p_librum_author_id) then
    raise exception 'LBA05 author has sales';
  end if;
  delete from public.librum_authors where id = p_librum_author_id;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_author_removed', p_librum_author_id,
    jsonb_build_object('name', v_name));
end;
$$;

-- ------------------------------------------------------------
-- 3. Email change turns off older links (fx4 a)
-- ------------------------------------------------------------
create or replace function public.librum_author_save(p_actor_id uuid, p_librum_author_id uuid, p_name text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_email text;
  v_revoked integer := 0;
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  if exists (select 1 from public.librum_authors la
              where la.email = lower(btrim(p_email)) and la.id <> p_librum_author_id) then
    raise exception 'LBA01 email already used by another author';
  end if;
  select la.email into v_old_email from public.librum_authors la where la.id = p_librum_author_id for update;
  if not found then
    raise exception 'no author for this id';
  end if;
  update public.librum_authors
     set name = btrim(p_name), email = lower(btrim(p_email))
   where id = p_librum_author_id;
  if v_old_email <> lower(btrim(p_email)) then
    update public.librum_author_links l
       set revoked_at = pg_catalog.clock_timestamp()
     where l.librum_author_id = p_librum_author_id and l.revoked_at is null;
    get diagnostics v_revoked = row_count;
  end if;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_author_saved', p_librum_author_id,
    jsonb_build_object('name', btrim(p_name), 'email_changed', v_old_email <> lower(btrim(p_email)), 'links_stopped', v_revoked));
exception
  when unique_violation then
    raise exception 'LBA01 email already used by another author';
end;
$$;

-- ------------------------------------------------------------
-- 4. Links: older ones stop only once the new one is emailed (fx5 a)
-- ------------------------------------------------------------
create or replace function public.librum_author_issue_link(p_librum_author_id uuid, p_sent_by uuid)
returns table (code text, email text, name text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := public.gift_new_token();
  v_expires timestamptz := pg_catalog.clock_timestamp() + interval '30 days';
begin
  insert into public.librum_author_links (librum_author_id, token_hash, expires_at, sent_by)
  values (p_librum_author_id, public.gift_token_hash(v_code), v_expires, p_sent_by);
  return query
    select v_code, la.email, la.name, v_expires from public.librum_authors la where la.id = p_librum_author_id;
end;
$$;

-- After the email: sent -> every other link of the author stops; not
-- sent -> this link is deleted (nobody has it) and the older ones keep
-- working. A link already turned off (the email was changed meanwhile)
-- or unknown: nothing happens.
create function public.librum_author_link_settle(p_code text, p_sent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link record;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{64}$' or p_sent is null then
    return;
  end if;
  select l.id, l.librum_author_id into v_link
    from public.librum_author_links l
   where l.token_hash = public.gift_token_hash(p_code) and l.revoked_at is null;
  if not found then
    return;
  end if;
  perform 1 from public.librum_authors la where la.id = v_link.librum_author_id for update;
  if p_sent then
    update public.librum_author_links l
       set revoked_at = pg_catalog.clock_timestamp()
     where l.librum_author_id = v_link.librum_author_id and l.id <> v_link.id and l.revoked_at is null;
  else
    delete from public.librum_author_links l where l.id = v_link.id and l.revoked_at is null;
  end if;
end;
$$;

revoke all on function public.librum_author_link_settle(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_link_settle(text, boolean) to service_role;

-- ------------------------------------------------------------
-- 5. Request page: also at most 20 links in 24 hours in total (fx3 a)
-- ------------------------------------------------------------
create or replace function public.librum_author_request_link(p_email text)
returns table (code text, email text, name text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- One request at a time, so the total can't be passed by requests
  -- arriving together. Taken before any row lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.librum_author_request_link'));
  select la.id into v_id from public.librum_authors la
   where la.email = lower(btrim(coalesce(p_email, '')))
   for update;
  if not found then
    return;
  end if;
  if (select count(*) from public.librum_author_links l
       where l.librum_author_id = v_id and l.sent_by is null
         and l.created_at > pg_catalog.clock_timestamp() - interval '1 hour') >= 3 then
    return;
  end if;
  if (select count(*) from public.librum_author_links l
       where l.sent_by is null
         and l.created_at > pg_catalog.clock_timestamp() - interval '24 hours') >= 20 then
    return;
  end if;
  return query select * from public.librum_author_issue_link(v_id, null);
end;
$$;

-- ------------------------------------------------------------
-- 6. Sales: from the stamps
-- ------------------------------------------------------------
-- One row per book and currency of the sales stamped with this author,
-- whatever name the book has now. Refunded and lost-disputed copies are
-- left out, like the author Sales page; a paid copy whose currency can't
-- be established is counted as sold but left out of every money figure
-- (currency null). Share per copy: the stamped percent, rounded to the
-- nearest minor unit.
create or replace function public.librum_author_sales(p_librum_author_id uuid)
returns table (
  book_id uuid,
  title text,
  currency text,
  copies_sold integer,
  free_copies integer,
  sales_minor bigint,
  share_minor bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with copies as (
    select b.id as book_id, b.title, p.amount_cents, c.share_bps,
           case when p.amount_cents > 0 and cp.currency_state = 'resolved' then cp.currency end as currency
      from public.librum_author_sale_credits c
      join public.purchases p on p.id = c.purchase_id
      join public.books b on b.id = p.book_id
      left join lateral public.purchase_currency_provenance(p.stripe_payment_intent_id, p.amount_cents) cp on true
     where c.librum_author_id = p_librum_author_id
       and p.refunded_at is null
       and not (
         p.stripe_payment_intent_id is not null
         and exists (select 1 from public.payment_disputes d
                      where d.status = 'lost' and d.stripe_payment_intent_id = p.stripe_payment_intent_id)
       )
  )
  select pr.book_id, pr.title, pr.currency,
         (count(*) filter (where pr.amount_cents > 0))::integer,
         (count(*) filter (where pr.amount_cents <= 0))::integer,
         coalesce(sum(pr.amount_cents) filter (where pr.currency is not null), 0)::bigint,
         coalesce(sum(round(pr.amount_cents::numeric * pr.share_bps / 10000)) filter (where pr.currency is not null), 0)::bigint
    from copies pr
   group by pr.book_id, pr.title, pr.currency
   order by pr.title, pr.book_id, pr.currency nulls first;
$$;
