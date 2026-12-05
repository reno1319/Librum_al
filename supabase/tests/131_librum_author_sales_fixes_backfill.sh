#!/usr/bin/env bash
# PUB build 2 fixes (migration 20261205120000): the migration's one-off
# stamping of sales made before it ('existing', audit PUBBUILD2-FIX r1
# L-b). LOCAL/DISPOSABLE DATABASE ONLY: it creates and drops its own
# database.
#
# The committed suites run on schema.sql, which has no sales before the
# migration, so they cannot see the back-stamping. This script builds the
# schema as it was BEFORE the migration (BASE_REF, default staging
# 729e0695), adds made-up authors, names, shares and sales, reads every
# author's sales page, applies the migration file, and checks:
#   * every author's sales page is identical before and after;
#   * each sale under a name that had an author is stamped 'existing' with
#     that author and the share of its day; other sales stay unstamped;
#   * an unstamped sale joins the author its name is given to afterwards.
#
# Usage, from the repo root, against a disposable PostgreSQL 17 server
# reached through PGHOST/PGPORT/PGUSER (a superuser):
#
#   LIBRUM_SQL_TESTS_DISPOSABLE=1 ./supabase/tests/131_librum_author_sales_fixes_backfill.sh

set -euo pipefail

if [ "${LIBRUM_SQL_TESTS_DISPOSABLE:-}" != "1" ]; then
  echo "refusing to run: set LIBRUM_SQL_TESTS_DISPOSABLE=1 to confirm the server is disposable" >&2
  exit 2
fi
case "${PGHOST:-}" in
  /*|localhost|127.0.0.1) ;;
  *) echo "refusing to run: PGHOST must be local (got '${PGHOST:-}')" >&2; exit 2 ;;
esac

cd "$(dirname "$0")/../.."
BASE_REF="${BASE_REF:-729e06957a7ad785f83f5d6e27e3cfe5627adfdc}"
MIGRATION="${MIGRATION:-supabase/migrations/20261205120000_librum_author_sales_fixes.sql}"
DB=librum_sqltest_131_backfill
WORKDIR="$(mktemp -d)"
P=(psql -X -q -v ON_ERROR_STOP=1)
Q=(psql -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB")

cleanup() {
  "${P[@]}" -d postgres -c "drop database if exists $DB" > /dev/null 2>&1 || true
  rm -rf "$WORKDIR"
}
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

git show "$BASE_REF:supabase/schema.sql" > "$WORKDIR/base.sql"
grep -q 'librum_author_sale_credits' "$WORKDIR/base.sql" && fail "BASE_REF already has the migration"

"${P[@]}" -d postgres -c "drop database if exists $DB" -c "create database $DB" > /dev/null
"${P[@]}" -d "$DB" -f supabase/tests/00_stub_supabase_platform.sql > /dev/null 2>&1
"${P[@]}" -d "$DB" -f "$WORKDIR/base.sql" > /dev/null 2>&1

# MADE-UP fixtures: Librum account L, Owner O; names N1 (author A), N2
# (author B), N3 (nobody's); books B1 + B2 under N1, B3 under N2, B4
# under N3, and BA of another account. A: 30% from 100 days ago, 45% from
# 20 days ago. B: no share until 10 days ago, then 25%. Sales spread over
# 120 days, paid (ALL, resolved), free and refunded.
"${P[@]}" -d "$DB" > /dev/null <<'SQL'
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1316000-0000-4000-8000-0000000000b1', 'p131b-l@test', now(), '{"display_name":"P131B L"}'),
  ('e1316000-0000-4000-8000-0000000000f0', 'p131b-o@test', now(), '{"display_name":"P131B O"}'),
  ('e1316000-0000-4000-8000-00000000000a', 'p131b-x@test', now(), '{"display_name":"P131B X"}');
update public.profiles set role = 'author', public_author_name = 'P131B X' where id = 'e1316000-0000-4000-8000-00000000000a';
insert into public.staff_members (user_id, role) values ('e1316000-0000-4000-8000-0000000000f0', 'owner');
set role service_role;
select public.create_librum_publisher_account('e1316000-0000-4000-8000-0000000000b1', 'e1316000-0000-4000-8000-0000000000f0');
reset role;
insert into public.pen_names (id, author_id, name) values
  ('e1316200-0000-4000-8000-000000000001', 'e1316000-0000-4000-8000-0000000000b1', 'P131B N1'),
  ('e1316200-0000-4000-8000-000000000002', 'e1316000-0000-4000-8000-0000000000b1', 'P131B N2'),
  ('e1316200-0000-4000-8000-000000000003', 'e1316000-0000-4000-8000-0000000000b1', 'P131B N3'),
  ('e1316200-0000-4000-8000-0000000000aa', 'e1316000-0000-4000-8000-00000000000a', 'P131B NA');
insert into public.books (id, author_id, pen_name_id, title, status, price_all, published_at) values
  ('e1316100-0000-4000-8000-000000000001', 'e1316000-0000-4000-8000-0000000000b1', 'e1316200-0000-4000-8000-000000000001', 'P131B B1', 'published', 499, now() - interval '200 days'),
  ('e1316100-0000-4000-8000-000000000002', 'e1316000-0000-4000-8000-0000000000b1', 'e1316200-0000-4000-8000-000000000001', 'P131B B2', 'published', 0, now() - interval '200 days'),
  ('e1316100-0000-4000-8000-000000000003', 'e1316000-0000-4000-8000-0000000000b1', 'e1316200-0000-4000-8000-000000000002', 'P131B B3', 'published', 499, now() - interval '200 days'),
  ('e1316100-0000-4000-8000-000000000004', 'e1316000-0000-4000-8000-0000000000b1', 'e1316200-0000-4000-8000-000000000003', 'P131B B4', 'published', 499, now() - interval '200 days'),
  ('e1316100-0000-4000-8000-0000000000a1', 'e1316000-0000-4000-8000-00000000000a', 'e1316200-0000-4000-8000-0000000000aa', 'P131B BA', 'published', 499, now() - interval '200 days');
create table public.p131b_ids (k text primary key, id uuid);
grant select, insert on public.p131b_ids to service_role;
set role service_role;
insert into public.p131b_ids values
  ('a', public.librum_author_add('e1316000-0000-4000-8000-0000000000f0', 'P131B A', 'p131b-a@example.test', 3000)),
  ('b', public.librum_author_add('e1316000-0000-4000-8000-0000000000f0', 'P131B B', 'p131b-b@example.test', null));
select public.librum_author_name_link('e1316000-0000-4000-8000-0000000000f0', (select id from public.p131b_ids where k = 'a'), 'e1316200-0000-4000-8000-000000000001');
select public.librum_author_name_link('e1316000-0000-4000-8000-0000000000f0', (select id from public.p131b_ids where k = 'b'), 'e1316200-0000-4000-8000-000000000002');
reset role;
update public.librum_author_shares set effective_from = now() - interval '100 days';
insert into public.librum_author_shares (librum_author_id, share_bps, effective_from) values
  ((select id from public.p131b_ids where k = 'a'), 4500, now() - interval '20 days'),
  ((select id from public.p131b_ids where k = 'b'), 2500, now() - interval '10 days');
-- Paid sales with a resolved currency (payments rows), 5 days apart,
-- never on a share's first day (each statement here has its own now()).
insert into public.payments (provider, provider_payment_id, amount_minor, currency, status, paid_at, regime)
select 'pok', 'p131b_pi_' || g, 49900, 'ALL', 'succeeded', now() - (g * 5 + 2) * interval '1 day', 'librum_ledger_v1'
  from generate_series(1, 24) g;
insert into public.purchases (book_id, amount_cents, stripe_payment_intent_id, created_at, refunded_at, regime)
select case g % 4 when 0 then 'e1316100-0000-4000-8000-000000000001'::uuid
                  when 1 then 'e1316100-0000-4000-8000-000000000003'::uuid
                  when 2 then 'e1316100-0000-4000-8000-000000000004'::uuid
                  else 'e1316100-0000-4000-8000-0000000000a1'::uuid end,
       49900, 'p131b_pi_' || g, now() - (g * 5 + 2) * interval '1 day',
       case when g = 8 then now() end, 'librum_ledger_v1'
  from generate_series(1, 24) g;
-- Free copies of B2.
insert into public.purchases (book_id, amount_cents, created_at, regime)
select 'e1316100-0000-4000-8000-000000000002', 0, now() - g * interval '7 days', 'librum_ledger_v1'
  from generate_series(1, 6) g;
SQL

A="$("${Q[@]}" -c "select id from public.p131b_ids where k = 'a'")"
B="$("${Q[@]}" -c "select id from public.p131b_ids where k = 'b'")"
SALES="select coalesce(string_agg(concat_ws('|', title, coalesce(currency, '-'), copies_sold, free_copies, sales_minor, share_minor), ';' order by title, currency nulls first), 'none') from public.librum_author_sales"

before_a="$("${Q[@]}" -c "$SALES('$A')")"
before_b="$("${Q[@]}" -c "$SALES('$B')")"
[ "$before_a" != "none" ] && [ "$before_b" != "none" ] || fail "fixtures made no sales: A=$before_a B=$before_b"

"${P[@]}" -d "$DB" -f "$MIGRATION" > /dev/null

after_a="$("${Q[@]}" -c "$SALES('$A')")"
after_b="$("${Q[@]}" -c "$SALES('$B')")"
[ "$before_a" = "$after_a" ] || fail "A's sales changed: before $before_a after $after_a"
[ "$before_b" = "$after_b" ] || fail "B's sales changed: before $before_b after $after_b"

# Every sale of B1/B2 (A) and B3 (B) stamped 'existing' with its day's share.
bad="$("${Q[@]}" -c "
  select count(*) from public.purchases p
   where p.book_id in ('e1316100-0000-4000-8000-000000000001', 'e1316100-0000-4000-8000-000000000002', 'e1316100-0000-4000-8000-000000000003')
     and not exists (
       select 1 from public.librum_author_sale_credits c
        where c.purchase_id = p.id and c.how = 'existing' and c.sold_at = p.created_at
          and c.librum_author_id = case when p.book_id = 'e1316100-0000-4000-8000-000000000003' then '$B'::uuid else '$A'::uuid end
          and c.share_bps = case
                when p.book_id = 'e1316100-0000-4000-8000-000000000003' then (case when p.created_at >= now() - interval '10 days' then 2500 else 0 end)
                when p.created_at >= now() - interval '20 days' then 4500
                when p.created_at >= now() - interval '100 days' then 3000 else 0 end)")"
[ "$bad" = "0" ] || fail "$bad linked sale(s) not stamped 'existing' with the author and share of their day"
stamped="$("${Q[@]}" -c "select count(*) from public.librum_author_sale_credits")"
linked="$("${Q[@]}" -c "select count(*) from public.purchases where book_id in ('e1316100-0000-4000-8000-000000000001', 'e1316100-0000-4000-8000-000000000002', 'e1316100-0000-4000-8000-000000000003')")"
[ "$stamped" = "$linked" ] || fail "stamped $stamped, expected only the $linked sales under linked names"

# B4's sales (N3, nobody's) join A when N3 is given to A.
unstamped="$("${Q[@]}" -c "select count(*) from public.purchases where book_id = 'e1316100-0000-4000-8000-000000000004'")"
[ "$unstamped" -gt 0 ] || fail "no B4 sales in the fixtures"
"${Q[@]}" > /dev/null -c "set role service_role; select public.librum_author_name_link('e1316000-0000-4000-8000-0000000000f0', '$A', 'e1316200-0000-4000-8000-000000000003')"
joined="$("${Q[@]}" -c "select count(*) from public.librum_author_sale_credits c join public.purchases p on p.id = c.purchase_id
                         where p.book_id = 'e1316100-0000-4000-8000-000000000004' and c.how = 'name_linked' and c.librum_author_id = '$A'")"
[ "$joined" = "$unstamped" ] || fail "B4: $joined of $unstamped sale(s) joined A"

echo "PASS: 131_librum_author_sales_fixes_backfill (A: $after_a; B: $after_b; $stamped existing, $joined joined)"
