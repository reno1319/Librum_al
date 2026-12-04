import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { librumBookActor, LIBRUM_HOME } from "@/lib/book-actor";
import { Alert } from "@/components/ui/alert";
import { PenNameCard } from "@/components/pen-name-card";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";
import type { OwnPenName } from "@/lib/pen-names";
import { updateLibrumAuthorName } from "@/app/(public)/dashboard/pen-names/actions";

export const metadata: Metadata = {
  title: "Librum author name",
};

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PUB build 1 part 1 (pictures pp1 a): one author name of the Librum
// account -- the same card authors have on Profili (photo, name, bio,
// links), saved by staff with their own login and recorded in the Audit
// log. The account's own "Librum" name is not edited here.
export default async function LibrumAuthorNamePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const { id } = await params;
  const { error: rawError, success: rawSuccess } = await searchParams;
  if (!UUID.test(id)) notFound();
  const actor = await librumBookActor();

  const [{ data: penName }, { data: books }, { data: series }] = await Promise.all([
    actor.db
      .from("pen_names")
      .select("id, name, bio, avatar_path, links, is_default, created_at")
      .eq("id", id)
      .eq("author_id", actor.authorId)
      .maybeSingle<OwnPenName>(),
    actor.db.from("books").select("id").eq("author_id", actor.authorId).eq("pen_name_id", id).returns<{ id: string }[]>(),
    actor.db.from("series").select("id").eq("author_id", actor.authorId).eq("pen_name_id", id).returns<{ id: string }[]>(),
  ]);
  if (!penName) notFound();
  if (penName.is_default) redirect(LIBRUM_HOME);
  const count = books?.length ?? 0;
  const photoUrl = penName.avatar_path
    ? createAdminClient().storage.from("avatars").getPublicUrl(penName.avatar_path).data.publicUrl
    : null;
  const error = pageErrorMessage(rawError);
  const success = pageSuccessMessage(rawSuccess);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <Link
        href={LIBRUM_HOME}
        className="focus-ring inline-flex min-h-11 items-center self-start rounded-sm text-sm text-primary underline underline-offset-2 hover:decoration-2"
      >
        &larr; Librum&rsquo;s books
      </Link>
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-[#806510] uppercase md:text-[0.8125rem]">
          Librum author name
        </p>
        <h1 className="mt-1 break-words font-serif text-[2rem] font-bold text-primary md:text-[2.5rem]">{penName.name}</h1>
        <p className="mt-1 text-sm text-muted">
          Photo, bio and links show on this author&rsquo;s page. Your name is saved with every change in the Audit log.
        </p>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}
      <PenNameCard
        penName={penName}
        bookCount={count}
        used={count > 0 || (series?.length ?? 0) > 0}
        photoUrl={photoUrl}
        uploaderId={actor.sessionUserId}
        updateAction={updateLibrumAuthorName.bind(null, penName.id)}
        deleteAction={null}
      />
    </main>
  );
}
