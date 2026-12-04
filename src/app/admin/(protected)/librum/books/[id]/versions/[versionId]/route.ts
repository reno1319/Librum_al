import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { readLibrumAccount } from "@/lib/librum-publisher";
import { BOOK_MANUSCRIPTS_BUCKET } from "@/lib/book-storage-path";
import { readEarlierBookFilePath } from "@/lib/book-file-versions";
import { isUuid } from "../../../../../books/book-admin-logic";

// PUB build 1 part 2 (lp2-1 a): "Shkarko" on an earlier file in a Librum
// book's Content tab, for staff (the author route serves an author their
// own book only). The same checks as that route, with the Librum account
// as the author: the row must be this Librum book's, already replaced,
// and the book's own key. A 5-minute signed URL; never cached.

const SIGNED_URL_SECONDS = 300;
const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const UNAVAILABLE_MESSAGE = "Ky skedar nuk është i disponueshëm.";

export function HEAD() {
  return new NextResponse(null, { status: 405, headers: { Allow: "GET" } });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; versionId: string }> }) {
  // Outside any try/catch: requireStaff redirects on its own.
  await requireStaff("books.review");
  const { id, versionId } = await params;
  const back = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url));
    for (const [key, value] of Object.entries(NO_STORE)) response.headers.set(key, value);
    return response;
  };
  if (!isUuid(id) || !isUuid(versionId)) return back("/admin/librum");
  const unavailable = () =>
    back(`/admin/librum/books/${id}/editor?tab=content&error=${encodeURIComponent(UNAVAILABLE_MESSAGE)}`);

  const admin = createAdminClient();
  const account = await readLibrumAccount(admin);
  if (account.kind !== "present") return unavailable();
  const { data: own, error: ownError } = await admin
    .from("books")
    .select("id")
    .eq("id", id)
    .eq("author_id", account.profileId)
    .maybeSingle<{ id: string }>();
  if (ownError || !own || own.id !== id) return back("/admin/librum");

  const version = await readEarlierBookFilePath(admin, { id, authorId: account.profileId }, versionId);
  if (version.kind !== "ok") return unavailable();

  const { data: signed, error: signError } = await admin.storage
    .from(BOOK_MANUSCRIPTS_BUCKET)
    .createSignedUrl(version.filePath, SIGNED_URL_SECONDS, { download: true });
  if (signError || !signed?.signedUrl) return unavailable();

  return back(signed.signedUrl);
}
