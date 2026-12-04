import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff";
import { BOOK_MANUSCRIPTS_BUCKET } from "@/lib/book-storage-path";
import { readLibrumBookFile } from "../librum-book-file";

const SIGNED_URL_SECONDS = 300;
const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const FILE_UNAVAILABLE_MESSAGE = "Ky skedar nuk është i disponueshëm.";

// PUB build 1 part 1: "Shkarko skedarin tim" in the editor for a Librum
// book -- a 5-minute signed link to its current file (as the review
// page's "Open the book file").
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Outside any try/catch: requireStaff redirects on its own.
  await requireStaff("books.review");
  const { id } = await params;
  const unavailable = () => {
    const response = NextResponse.redirect(
      new URL(`/admin/librum?error=${encodeURIComponent(FILE_UNAVAILABLE_MESSAGE)}`, request.url),
    );
    for (const [key, value] of Object.entries(NO_STORE)) response.headers.set(key, value);
    return response;
  };
  const file = await readLibrumBookFile(id);
  if (!file) return unavailable();
  const { data: signed, error } = await file.admin.storage
    .from(BOOK_MANUSCRIPTS_BUCKET)
    .createSignedUrl(file.filePath, SIGNED_URL_SECONDS, { download: true });
  if (error || !signed?.signedUrl) return unavailable();
  const response = NextResponse.redirect(signed.signedUrl);
  for (const [key, value] of Object.entries(NO_STORE)) response.headers.set(key, value);
  return response;
}
