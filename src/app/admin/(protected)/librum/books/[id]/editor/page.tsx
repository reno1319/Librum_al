import type { Metadata } from "next";
import { BookEditorView } from "@/components/book-editor-view";
import { pageErrorMessage, pageSuccessMessage } from "@/lib/page-messages";

export const metadata: Metadata = {
  title: "Librum book",
};

export const dynamic = "force-dynamic";

// PUB build 1 part 1 (lp1 a, pictures pp1 a): the author's book editor,
// opened by an Owner or Admin for a Librum account book
// (src/components/book-editor-view.tsx, mode "librum").
export default async function LibrumBookEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; error?: string; success?: string; ebook_cover?: string; mungon?: string; oferta?: string }>;
}) {
  const { id } = await params;
  const { tab, error: rawError, success: rawSuccess, ebook_cover, mungon, oferta } = await searchParams;
  return BookEditorView({
    mode: "librum",
    id,
    query: { tab, ebook_cover, mungon, oferta },
    error: pageErrorMessage(rawError),
    success: pageSuccessMessage(rawSuccess),
  });
}
