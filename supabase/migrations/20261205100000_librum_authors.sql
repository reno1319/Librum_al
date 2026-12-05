-- PUB build 2: the authors Librum publishes, their share, and their
-- private sales link (Renato 2026-12-05, "nx1 a"; design
-- /mnt/project-files/librum-publisher-2026-11-27/PUB-DESIGN-r3.md pf1-pf4;
-- build answers b2q1 a, b2q2 a, b2q3 b, b2q4 a, b2q5 b, pm1 a; pictures
-- pb2 a).
--
-- An author under contract is a real person (name + email, seen by staff
-- only) who owns one or more of the Librum account's author names (pen
-- names). Their share is a fixed percent of the price the reader paid
-- (b2q1 a), set per author by an Owner only (pf4, b2q2 a); a new share
-- applies to sales from the moment it is saved, earlier sales keep the
-- share they were made under (pf3 a). They see their sales on a private
-- page reached by an emailed link that works for 30 days (pf1 a); only
-- the newest link of an author works.
--
-- What this adds (all service role only; the app calls them after its
-- own staff check, or, for the two author-side functions, with no
-- session at all):
-- 1. librum_authors, librum_author_names, librum_author_shares,
--    librum_author_links.
-- 2. librum_author_add / _save / _set_share / _name_link / _name_unlink /
--    _remove (staff, each writes its admin_audit_log row with the staff
--    member's id). Refusals the app shows: LBA01 email taken, LBA02 not an
--    Owner (share), LBA03 name belongs to another author, LBA04 author
--    still has names.
-- 3. librum_author_new_link (staff "Send link") and
--    librum_author_request_link (the author's request page, at most 3 an
--    hour per author, silent otherwise): a new 64-hex code, only its
--    sha256 stored; older links of the author stop working.
-- 4. librum_author_link_open(code): whose page a code opens, or nothing.
-- 5. librum_author_sales(author): copies, free copies, money and share
--    per book and currency, for books under the author's names.
--
-- Nothing here is readable or writable by anon or authenticated.
-- Rollback: supabase/tests/130_librum_authors.rollback.sql

-- ------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------
create table public.librum_authors (
  id uuid primary key default gen_random_uuid(),
  name text not null
    constraint librum_authors_name_check
    check (char_length(name) between 1 and 120 and name = btrim(name)),
  email text not null
    constraint librum_authors_email_check
    check (char_length(email) between 3 and 254 and email = lower(btrim(email)) and email like '%_@_%'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint librum_authors_email_key unique (email)
);

alter table public.librum_authors enable row level security;
revoke all on table public.librum_authors from public, anon, authenticated, service_role;
grant select on table public.librum_authors to service_role;

-- One author name belongs to at most one author.
create table public.librum_author_names (
  pen_name_id uuid primary key references public.pen_names(id) on delete cascade,
  librum_author_id uuid not null references public.librum_authors(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index librum_author_names_author_idx on public.librum_author_names (librum_author_id);
alter table public.librum_author_names enable row level security;
revoke all on table public.librum_author_names from public, anon, authenticated, service_role;
grant select on table public.librum_author_names to service_role;

-- Every share an author has had; the one in force for a sale is the
-- newest with effective_from at or before the sale.
create table public.librum_author_shares (
  id uuid primary key default gen_random_uuid(),
  librum_author_id uuid not null references public.librum_authors(id) on delete cascade,
  share_bps integer not null
    constraint librum_author_shares_share_bps_check check (share_bps between 0 and 10000),
  effective_from timestamptz not null default now(),
  set_by uuid references public.profiles(id) on delete set null
);

create index librum_author_shares_author_idx on public.librum_author_shares (librum_author_id, effective_from desc);
alter table public.librum_author_shares enable row level security;
revoke all on table public.librum_author_shares from public, anon, authenticated, service_role;
grant select on table public.librum_author_shares to service_role;

-- Sales links: only the sha256 of the code is kept. sent_by is the staff
-- member who pressed "Send link", null when the author asked for it.
create table public.librum_author_links (
  id uuid primary key default gen_random_uuid(),
  librum_author_id uuid not null references public.librum_authors(id) on delete cascade,
  token_hash text not null
    constraint librum_author_links_token_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  sent_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  constraint librum_author_links_token_hash_key unique (token_hash)
);

create index librum_author_links_author_idx on public.librum_author_links (librum_author_id, created_at desc);
alter table public.librum_author_links enable row level security;
revoke all on table public.librum_author_links from public, anon, authenticated, service_role;
grant select on table public.librum_author_links to service_role;

-- ------------------------------------------------------------
-- 2. Staff changes
-- ------------------------------------------------------------
-- Owner or Admin (the app's books.review); p_owner_only: Owner.
create function public.librum_author_assert_staff(p_actor_id uuid, p_owner_only boolean)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null
     or not exists (select 1 from public.staff_members sm
                     where sm.user_id = p_actor_id
                       and sm.role = any (case when p_owner_only then array['owner'] else array['owner', 'admin'] end))
  then
    if p_owner_only and exists (select 1 from public.staff_members sm
                                 where sm.user_id = p_actor_id and sm.role = 'admin') then
      raise exception 'LBA02 only an Owner can set a share';
    end if;
    raise exception 'not authorized';
  end if;
end;
$$;

revoke all on function public.librum_author_assert_staff(uuid, boolean) from public, anon, authenticated, service_role;

create function public.librum_author_audit(p_actor_id uuid, p_action text, p_author_id uuid, p_metadata jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, p_action, 'librum_authors', p_author_id, coalesce(p_metadata, '{}'::jsonb));
$$;

revoke all on function public.librum_author_audit(uuid, text, uuid, jsonb) from public, anon, authenticated, service_role;

create function public.librum_author_add(p_actor_id uuid, p_name text, p_email text, p_share_bps integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  -- Only an Owner gives a share; an Admin adds the author without one.
  if p_share_bps is not null then
    perform public.librum_author_assert_staff(p_actor_id, true);
  end if;
  if exists (select 1 from public.librum_authors la where la.email = lower(btrim(p_email))) then
    raise exception 'LBA01 email already used by another author';
  end if;

  insert into public.librum_authors (name, email, created_by)
  values (btrim(p_name), lower(btrim(p_email)), p_actor_id)
  returning id into v_id;

  if p_share_bps is not null then
    insert into public.librum_author_shares (librum_author_id, share_bps, set_by)
    values (v_id, p_share_bps, p_actor_id);
  end if;

  perform public.librum_author_audit(p_actor_id, 'librum.contract_author_added', v_id,
    jsonb_build_object('name', btrim(p_name), 'share_bps', p_share_bps));
  return v_id;
exception
  when unique_violation then
    raise exception 'LBA01 email already used by another author';
end;
$$;

revoke all on function public.librum_author_add(uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_add(uuid, text, text, integer) to service_role;

create function public.librum_author_save(p_actor_id uuid, p_librum_author_id uuid, p_name text, p_email text)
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

revoke all on function public.librum_author_save(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_save(uuid, uuid, text, text) to service_role;

create function public.librum_author_set_share(p_actor_id uuid, p_librum_author_id uuid, p_share_bps integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.librum_author_assert_staff(p_actor_id, true);
  if p_share_bps is null then
    raise exception 'missing share';
  end if;
  perform 1 from public.librum_authors la where la.id = p_librum_author_id for update;
  if not found then
    raise exception 'no author for this id';
  end if;
  -- Applies from now on; earlier sales keep the share of their day.
  insert into public.librum_author_shares (librum_author_id, share_bps, effective_from, set_by)
  values (p_librum_author_id, p_share_bps, pg_catalog.clock_timestamp(), p_actor_id);
  perform public.librum_author_audit(p_actor_id, 'librum.contract_share_set', p_librum_author_id,
    jsonb_build_object('share_bps', p_share_bps));
end;
$$;

revoke all on function public.librum_author_set_share(uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_set_share(uuid, uuid, integer) to service_role;

create function public.librum_author_name_link(p_actor_id uuid, p_librum_author_id uuid, p_pen_name_id uuid)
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

revoke all on function public.librum_author_name_link(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_name_link(uuid, uuid, uuid) to service_role;

create function public.librum_author_name_unlink(p_actor_id uuid, p_librum_author_id uuid, p_pen_name_id uuid)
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

revoke all on function public.librum_author_name_unlink(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_name_unlink(uuid, uuid, uuid) to service_role;

create function public.librum_author_remove(p_actor_id uuid, p_librum_author_id uuid)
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

revoke all on function public.librum_author_remove(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_remove(uuid, uuid) to service_role;

-- ------------------------------------------------------------
-- 3. Sales links
-- ------------------------------------------------------------
-- A new 30-day link for one author; their older links stop working.
-- Returns the code (only here, for the email) and where it goes.
create function public.librum_author_issue_link(p_librum_author_id uuid, p_sent_by uuid)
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

revoke all on function public.librum_author_issue_link(uuid, uuid) from public, anon, authenticated, service_role;

create function public.librum_author_new_link(p_actor_id uuid, p_librum_author_id uuid)
returns table (code text, email text, name text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.librum_author_assert_staff(p_actor_id, false);
  perform 1 from public.librum_authors la where la.id = p_librum_author_id for update;
  if not found then
    raise exception 'no author for this id';
  end if;
  perform public.librum_author_audit(p_actor_id, 'librum.contract_link_sent', p_librum_author_id, '{}'::jsonb);
  return query select * from public.librum_author_issue_link(p_librum_author_id, p_actor_id);
end;
$$;

revoke all on function public.librum_author_new_link(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_new_link(uuid, uuid) to service_role;

-- The author's request page. No row (and no error) when the email is
-- nobody's or the author already asked 3 times in the last hour, so the
-- page answers the same either way.
create function public.librum_author_request_link(p_email text)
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

revoke all on function public.librum_author_request_link(text) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_request_link(text) to service_role;

-- ------------------------------------------------------------
-- 4. Opening a link
-- ------------------------------------------------------------
create function public.librum_author_link_open(p_code text)
returns table (librum_author_id uuid, name text, share_bps integer, share_from timestamptz, expires_at timestamptz)
language sql
volatile
security definer
set search_path = ''
as $$
  select la.id, la.name, s.share_bps, s.effective_from, l.expires_at
    from public.librum_author_links l
    join public.librum_authors la on la.id = l.librum_author_id
    left join lateral (
      select sh.share_bps, sh.effective_from
        from public.librum_author_shares sh
       where sh.librum_author_id = la.id and sh.effective_from <= pg_catalog.clock_timestamp()
       order by sh.effective_from desc
       limit 1
    ) s on true
   where p_code is not null
     and p_code ~ '^[0-9a-f]{64}$'
     and l.token_hash = public.gift_token_hash(p_code)
     and l.revoked_at is null
     and l.expires_at > pg_catalog.clock_timestamp();
$$;

revoke all on function public.librum_author_link_open(text) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_link_open(text) to service_role;

-- ------------------------------------------------------------
-- 5. Sales
-- ------------------------------------------------------------
-- One row per book (of the Librum account, under one of the author's
-- names) and currency. A copy with amount 0 is a free copy (currency
-- null). Refunded and lost-disputed copies are left out, like the
-- author Sales page. A paid copy whose currency can't be established is
-- counted as sold but left out of every money figure (currency null),
-- like the Sales page. Share per copy: the percent in force at the
-- copy's time, rounded to the nearest minor unit; 0 before any share
-- was set.
create function public.librum_author_sales(p_librum_author_id uuid)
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

revoke all on function public.librum_author_sales(uuid) from public, anon, authenticated, service_role;
grant execute on function public.librum_author_sales(uuid) to service_role;
