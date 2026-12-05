#!/usr/bin/env bash
# PUB build 2 fixes (migration 20261205120000): a purchase saving sales of
# Librum books and staff giving an author name to an author, in genuinely
# concurrent transactions. LOCAL/DISPOSABLE DATABASE ONLY.
#
# 131_librum_author_sales_fixes.test.sql runs on ONE connection, so it
# cannot show the lock order. A sale's stamp (trigger
# librum_author_credit_purchase) locks the book's author name FOR KEY
# SHARE, then the stamp's foreign key locks the author FOR KEY SHARE.
# librum_author_name_link must take the name first and the author with a
# lock a key-share lock never waits for (FOR NO KEY UPDATE), or a purchase
# of several books can deadlock with it, and the purchase may be the side
# PostgreSQL cancels (audit PUBBUILD2-FIX r1 F-1). Each scenario:
#
#   free_then_linked  One purchase: a book under name Z (nobody's) is
#                     saved; staff start giving Z to author A and must
#                     WAIT on the purchase; the purchase then saves a book
#                     under name X (A's) and commits. Both succeed: the Z
#                     book joins A ('name_linked'), the X book is A's
#                     ('sale'). On r1 this was "deadlock detected".
#   linked_then_free  One purchase: a book under X (A's) is saved; staff
#                     give name Y (nobody's) to A, which must NOT wait (the
#                     purchase only holds X and a key-share lock on A);
#                     the purchase then saves a book under Y and commits.
#                     Both succeed; the Y book is A's ('sale').
#
# Races are CONSTRUCTED, never hoped for: the purchase session pauses
# between its two inserts on a marker file (psql \!), and a bounded poll
# of pg_stat_activity proves the staff session is waiting on a lock (or
# has finished) before the purchase goes on. No assertion depends on
# timing.
#
# Usage: PGDATABASE=librum_test ./supabase/tests/131_librum_author_sales_fixes_contention.sh
# (or pass the database name as $1), on a database built from
# 00_stub_supabase_platform.sql + supabase/schema.sql. ROUNDS=n repeats
# every scenario. Fixtures are committed (separate connections must see
# them) and removed on exit.

set -euo pipefail

DB="${1:-${PGDATABASE:-librum_test}}"
ROUNDS="${ROUNDS:-2}"
WORKDIR="$(mktemp -d)"

L="e1315000-0000-4000-8000-0000000000b1"
O="e1315000-0000-4000-8000-0000000000f0"
NX="e1315200-0000-4000-8000-00000000000a"
NY="e1315200-0000-4000-8000-00000000000b"
NZ="e1315200-0000-4000-8000-00000000000c"
BX="e1315100-0000-4000-8000-00000000000a"
BY="e1315100-0000-4000-8000-00000000000b"
BZ="e1315100-0000-4000-8000-00000000000c"

psql_q() { psql -X -q -t -A -d "$DB" -v ON_ERROR_STOP=1 "$@"; }

remove_fixtures() {
  psql_q > /dev/null <<SQL
begin;
delete from public.librum_author_sale_credits where purchase_id in (select id from public.purchases where book_id in ('$BX', '$BY', '$BZ'));
delete from public.purchases where book_id in ('$BX', '$BY', '$BZ');
delete from public.books where id in ('$BX', '$BY', '$BZ');
delete from public.librum_author_names where pen_name_id in ('$NX', '$NY', '$NZ');
delete from public.librum_author_links where librum_author_id in (select id from public.librum_authors where email = 'p131c-a@example.test');
delete from public.librum_author_shares where librum_author_id in (select id from public.librum_authors where email = 'p131c-a@example.test');
delete from public.librum_authors where email = 'p131c-a@example.test';
delete from public.pen_names where id in ('$NX', '$NY', '$NZ');
commit;
SQL
}

cleanup() {
  remove_fixtures > /dev/null 2>&1 || true
  rm -rf "$WORKDIR"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# The Librum account (made once), names X (A's), Y and Z (nobody's), a
# book under each, author A with a 30% share. Prints A's id.
reset_fixtures() {
  remove_fixtures
  psql_q > /dev/null <<SQL
begin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('$L', 'p131c-l@test', now(), '{"display_name":"P131C L"}'),
  ('$O', 'p131c-o@test', now(), '{"display_name":"P131C Owner"}')
on conflict (id) do nothing;
insert into public.staff_members (user_id, role) values ('$O', 'owner') on conflict do nothing;
set local role service_role;
select public.create_librum_publisher_account('$L', '$O')
 where not exists (select 1 from public.librum_publisher_account);
reset role;
commit;
SQL
  local acct
  acct="$(psql_q -c "select profile_id from public.librum_publisher_account")"
  [ "$acct" = "$L" ] || fail "another Librum account exists; run against a disposable database"
  psql_q -c "set role service_role; select public.librum_author_add('$O', 'P131C A', 'p131c-a@example.test', 3000)" > "$WORKDIR/a.id"
  local a; a="$(tail -n 1 "$WORKDIR/a.id")"
  psql_q > /dev/null <<SQL
begin;
insert into public.pen_names (id, author_id, name) values
  ('$NX', '$L', 'P131C X'), ('$NY', '$L', 'P131C Y'), ('$NZ', '$L', 'P131C Z');
insert into public.books (id, author_id, pen_name_id, title, status, price_all, published_at) values
  ('$BX', '$L', '$NX', 'P131C BX', 'published', 499, now()),
  ('$BY', '$L', '$NY', 'P131C BY', 'published', 499, now()),
  ('$BZ', '$L', '$NZ', 'P131C BZ', 'published', 499, now());
set local role service_role;
select public.librum_author_name_link('$O', '$a', '$NX');
commit;
SQL
  echo "$a"
}

outcome() {
  local f="$1" line
  line="$(grep '^RESULT|' "$f" || true)"
  if [ -n "$line" ]; then
    printf '%s' "$line" | cut -d'|' -f2-
    return
  fi
  local st
  st="$(grep -o 'ERROR:  [0-9A-Z]\{5\}' "$f" | head -n 1 | cut -c9- || true)"
  printf 'ERR:%s' "${st:-unknown}"
}

# scenario <label> <first book> <second book> <name staff link> <author> <wait|nowait>
scenario() {
  local label="$1" first="$2" second="$3" name="$4" a="$5" mode="$6"
  local ready="$WORKDIR/$label.ready" release="$WORKDIR/$label.release"
  rm -f "$ready" "$release"
  cat > "$WORKDIR/$label.wait.sh" <<WAITEOF
#!/usr/bin/env bash
for _ in \$(seq 1 1200); do [ -f "$release" ] && exit 0; sleep 0.05; done
exit 1
WAITEOF
  chmod +x "$WORKDIR/$label.wait.sh"
  cat > "$WORKDIR/$label.buy.sql" <<SQL
\\set ON_ERROR_STOP on
\\set VERBOSITY verbose
begin;
insert into public.purchases (book_id, amount_cents, regime) values ('$first', 49900, 'librum_ledger_v1');
\\! touch $ready
\\! $WORKDIR/$label.wait.sh
insert into public.purchases (book_id, amount_cents, regime) values ('$second', 49900, 'librum_ledger_v1');
commit;
select 'RESULT|bought';
SQL
  cat > "$WORKDIR/$label.link.sql" <<SQL
\\set ON_ERROR_STOP on
\\set VERBOSITY verbose
begin;
set local role service_role;
\\o /dev/null
select public.librum_author_name_link('$O', '$a', '$name');
\\o
commit;
select 'RESULT|linked';
SQL
  PGAPPNAME="p131c_buy" psql -X -q -t -A -d "$DB" -f "$WORKDIR/$label.buy.sql" > "$WORKDIR/$label.buy.out" 2>&1 &
  local buy_pid=$!
  local waited=0
  until [ -f "$ready" ]; do
    sleep 0.05; waited=$((waited + 1))
    if [ "$waited" -ge 400 ] || ! kill -0 "$buy_pid" 2>/dev/null; then
      touch "$release"; wait "$buy_pid" 2>/dev/null || true
      cat "$WORKDIR/$label.buy.out" >&2 || true
      fail "$label: the purchase never saved its first book"
    fi
  done

  PGAPPNAME="p131c_link" psql -X -q -t -A -d "$DB" -f "$WORKDIR/$label.link.sql" > "$WORKDIR/$label.link.out" 2>&1 &
  local link_pid=$!
  waited=0
  if [ "$mode" = "wait" ]; then
    until [ "$(psql_q -c "select count(*) from pg_stat_activity where datname = current_database()
                            and application_name = 'p131c_link' and wait_event_type = 'Lock'")" = "1" ]; do
      sleep 0.05; waited=$((waited + 1))
      if [ "$waited" -ge 400 ]; then
        touch "$release"; wait "$buy_pid" 2>/dev/null || true; wait "$link_pid" 2>/dev/null || true
        cat "$WORKDIR/$label.link.out" >&2 || true
        fail "$label: the name link never waited on the purchase"
      fi
    done
  else
    # Must finish while the purchase is still open.
    wait "$link_pid" || true
    [ "$(outcome "$WORKDIR/$label.link.out")" = "linked" ] \
      || fail "$label: the name link did not finish while the purchase was open: $(cat "$WORKDIR/$label.link.out")"
  fi

  touch "$release"
  wait "$buy_pid" || true
  wait "$link_pid" 2>/dev/null || true

  local buy link
  buy="$(outcome "$WORKDIR/$label.buy.out")"; link="$(outcome "$WORKDIR/$label.link.out")"
  [ "$buy" = "bought" ] || fail "$label: the purchase failed: $buy $(cat "$WORKDIR/$label.buy.out")"
  [ "$link" = "linked" ] || fail "$label: the name link failed: $link $(cat "$WORKDIR/$label.link.out")"
}

stamp() {
  psql_q -c "select coalesce(string_agg(c.librum_author_id::text || ':' || c.how, ','), 'none')
               from public.purchases p left join public.librum_author_sale_credits c on c.purchase_id = p.id
              where p.book_id = '$1'"
}

for round in $(seq 1 "$ROUNDS"); do
  a="$(reset_fixtures)"
  scenario "free_then_linked_$round" "$BZ" "$BX" "$NZ" "$a" wait
  [ "$(stamp "$BZ")" = "$a:name_linked" ] || fail "free_then_linked: the Z book joined A: $(stamp "$BZ")"
  [ "$(stamp "$BX")" = "$a:sale" ] || fail "free_then_linked: the X book is A's sale: $(stamp "$BX")"
  echo "ok free_then_linked round $round"

  a="$(reset_fixtures)"
  scenario "linked_then_free_$round" "$BX" "$BY" "$NY" "$a" nowait
  [ "$(stamp "$BX")" = "$a:sale" ] || fail "linked_then_free: the X book is A's sale: $(stamp "$BX")"
  [ "$(stamp "$BY")" = "$a:sale" ] || fail "linked_then_free: the Y book is A's sale: $(stamp "$BY")"
  echo "ok linked_then_free round $round"
done

echo "PASS: 131_librum_author_sales_fixes_contention ($ROUNDS rounds)"
