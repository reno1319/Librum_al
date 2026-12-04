import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/staff";
import { buildReaderContent } from "@/lib/epub-reader";
import { resolveBookByline } from "@/lib/book-byline";
import { BOOK_MANUSCRIPTS_BUCKET } from "@/lib/book-storage-path";
import { readLibrumBookFile } from "../librum-book-file";

const NO_STORE = { "Cache-Control": "private, no-store" };

// PUB build 1 part 1: the whole Librum book, for the editor's preview
// (the same answer /api/books/[id]/sample gives an author in ?mode=full).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Outside any try/catch: requireStaff redirects on its own.
  await requireStaff("books.review");
  const { id } = await params;
  const file = await readLibrumBookFile(id);
  if (!file) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });

  const { data: blob, error } = await file.admin.storage.from(BOOK_MANUSCRIPTS_BUCKET).download(file.filePath);
  if (error || !blob) return NextResponse.json({ error: "sample_unavailable" }, { status: 404, headers: NO_STORE });
  const content = await buildReaderContent(Buffer.from(await blob.arrayBuffer()), "full");
  if (!content.available) return NextResponse.json({ error: "sample_unavailable" }, { status: 404, headers: NO_STORE });

  return NextResponse.json(
    {
      bookId: file.book.id,
      title: file.book.title,
      author: resolveBookByline(file.book),
      mode: "full",
      html: content.html,
      toc: content.toc,
      approximatePercent: content.approximatePercent,
    },
    { headers: NO_STORE },
  );
}
