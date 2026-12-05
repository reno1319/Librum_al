-- LOCAL/DISPOSABLE DATABASE OR REVIEWED RUN ONLY.
--
-- Rollback for PUB build 2
-- (supabase/migrations/20261205100000_librum_authors.sql).
-- Drops the thirteen functions and the four tables it added.
-- Data lost: every author under contract, their shares, which author
-- names were theirs, and their sales links (any link already emailed
-- stops working). Audit rows (librum.contract_*) stay. The app change
-- that goes with it (Authors under contract in Admin, /botime/shitjet)
-- must be reverted first, or its calls fail.

begin;

drop function public.librum_author_sales(uuid);
drop function public.librum_author_link_open(text);
drop function public.librum_author_request_link(text);
drop function public.librum_author_new_link(uuid, uuid);
drop function public.librum_author_issue_link(uuid, uuid);
drop function public.librum_author_remove(uuid, uuid);
drop function public.librum_author_name_unlink(uuid, uuid, uuid);
drop function public.librum_author_name_link(uuid, uuid, uuid);
drop function public.librum_author_set_share(uuid, uuid, integer);
drop function public.librum_author_save(uuid, uuid, text, text);
drop function public.librum_author_add(uuid, text, text, integer);
drop function public.librum_author_audit(uuid, text, uuid, jsonb);
drop function public.librum_author_assert_staff(uuid, boolean);

drop table public.librum_author_links;
drop table public.librum_author_shares;
drop table public.librum_author_names;
drop table public.librum_authors;

commit;
