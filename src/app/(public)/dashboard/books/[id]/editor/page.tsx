import type { Metadata } from "next";
import { BookEditorView } from "@/components/book-editor-view";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";

export const metadata: Metadata = {
  title: "Redaktori i librit",
};

export const dynamic = "force-dynamic";

// BD15 P2: the book editor (src/components/book-editor-view.tsx). PUB
// build 1 moved its body there unchanged, so Admin opens the same editor
// for the Librum account's books.
export default async function BookEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; error?: string; success?: string; ebook_cover?: string; mungon?: string; oferta?: string }>;
}) {
  const { id } = await params;
  // Called, not rendered as an element, so the page returns the editor itself.
  const { tab, error: rawError, success: rawSuccess, ebook_cover, mungon, oferta } = await searchParams;
  return BookEditorView({
    mode: "author",
    id,
    query: { tab, ebook_cover, mungon, oferta },
    error: pageErrorMessage(rawError),
    success: pageSuccessMessage(rawSuccess),
  });
}
