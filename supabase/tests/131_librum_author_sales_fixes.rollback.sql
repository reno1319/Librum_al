-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for the PUB build 2 fixes
-- (supabase/migrations/20261205120000_librum_author_sales_fixes.sql).
-- Puts back the seven functions exactly as migration 20261205100000 made
-- them, then drops the sale stamps, their trigger and helpers, and
-- librum_author_link_settle.
-- Data lost: every sale stamp (the sales page goes back to following
-- the names as they are now). Links and everything else stay. The app
-- change that goes with it (librum_author_link_settle calls) must be
-- reverted first, or its calls fail.

begin;

create or replace function public.librum_author_save(p_actor_id uuid, p_librum_author_id uuid, p_name text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  if exists (select 1 from public.librum_authors la
              where la.email = lower(btrim(p_email)) and la.id <> p_librum_author_id) then
    raise exception 'LBA01 email already used by another author';
  end if;
  update public.librum_authors
     set name = btrim(p_name), email = lower(btrim(p_email))
   where id = p_librum_author_id;
  if not found then
    raise exception 'no author for this id';
  end if;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_author_saved', p_librum_author_id,
    jsonb_build_object('name', btrim(p_name)));
exception
  when unique_violation then
    raise exception 'LBA01 email already used by another author';
end;
$$;

create or replace function public.librum_author_name_link(p_actor_id uuid, p_librum_author_id uuid, p_pen_name_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  perform 1 from public.librum_authors la where la.id = p_librum_author_id for update;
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
  perform public.librum_author_audit(p_actor_id, 'librum.contract_name_linked', p_librum_author_id,
    jsonb_build_object('pen_name_id', p_pen_name_id));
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
  delete from public.librum_authors where id = p_librum_author_id;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_author_removed', p_librum_author_id,
    jsonb_build_object('name', v_name));
end;
$$;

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
  update public.librum_author_links l
     set revoked_at = pg_catalog.clock_timestamp()
   where l.librum_author_id = p_librum_author_id and l.revoked_at is null;
  insert into public.librum_author_links (librum_author_id, token_hash, expires_at, sent_by)
  values (p_librum_author_id, public.gift_token_hash(v_code), v_expires, p_sent_by);
  return query
    select v_code, la.email, la.name, v_expires from public.librum_authors la where la.id = p_librum_author_id;
end;
$$;

create or replace function public.librum_author_request_link(p_email text)
returns table (code text, email text, name text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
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
  return query select * from public.librum_author_issue_link(v_id, null);
end;
$$;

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
  with author_books as (
    select b.id, b.title
      from public.books b
      join public.librum_publisher_account a on a.profile_id = b.author_id
      join public.librum_author_names ln on ln.pen_name_id = b.pen_name_id
     where ln.librum_author_id = p_librum_author_id
  ),
  copies as (
    select ab.id as book_id, ab.title, p.amount_cents, p.created_at,
           case when p.amount_cents > 0 and cp.currency_state = 'resolved' then cp.currency end as currency
      from author_books ab
      join public.purchases p on p.book_id = ab.id
      left join lateral public.purchase_currency_provenance(p.stripe_payment_intent_id, p.amount_cents) cp on true
     where p.refunded_at is null
       and not (
         p.stripe_payment_intent_id is not null
         and exists (select 1 from public.payment_disputes d
                      where d.status = 'lost' and d.stripe_payment_intent_id = p.stripe_payment_intent_id)
       )
  ),
  priced as (
    select c.*,
           coalesce((select sh.share_bps from public.librum_author_shares sh
                      where sh.librum_author_id = p_librum_author_id and sh.effective_from <= c.created_at
                      order by sh.effective_from desc limit 1), 0) as share_bps
      from copies c
  )
  select pr.book_id, pr.title, pr.currency,
         (count(*) filter (where pr.amount_cents > 0))::integer,
         (count(*) filter (where pr.amount_cents <= 0))::integer,
         coalesce(sum(pr.amount_cents) filter (where pr.currency is not null), 0)::bigint,
         coalesce(sum(round(pr.amount_cents::numeric * pr.share_bps / 10000)) filter (where pr.currency is not null), 0)::bigint
    from priced pr
   group by pr.book_id, pr.title, pr.currency
   order by pr.title, pr.book_id, pr.currency nulls first;
$$;

drop function public.librum_author_link_settle(text, boolean);
drop trigger purchases_librum_author_credit on public.purchases;
drop function public.librum_author_credit_purchase();
drop table public.librum_author_sale_credits;
drop function public.librum_author_share_at(uuid, timestamptz);

commit;
