import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { createLibrumSeriesFromEditor, saveLibrumBookDetails } from "@/app/(public)/dashboard/books/editor-actions";
import { librumBookActor, LIBRUM_HOME, LIBRUM_HOME_LABEL } from "@/lib/book-actor";
import { BookEditorShell } from "@/components/book-editor-shell";
import { BookDetailsForm, type DetailsFormValues } from "@/components/book-details-form";
import { LibrumEditingNotice } from "@/components/book-editor-view";
import { pageErrorMessage } from "@/lib/page-messages";

export const metadata: Metadata = {
  title: "New Librum book",
};

export const dynamic = "force-dynamic";

// PUB build 1 part 1 (pictures pp1 a): "+ New book" on Admin > Librum's
// books -- the author's new-book page, for the Librum account. The book
// names one of the account's author names (never "Librum" itself); the
// first save creates the draft and continues in the Librum editor.
export default async function NewLibrumBookPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error: rawError } = await searchParams;
  const actor = await librumBookActor();

  const [{ data: penNames }, { data: series }] = await Promise.all([
    actor.db
      .from("pen_names")
      .select("id, name, is_default")
      .eq("author_id", actor.authorId)
      .eq("is_default", false)
      .order("created_at")
      .returns<{ id: string; name: string; is_default: boolean }[]>(),
    actor.db
      .from("series")
      .select("id, title, pen_name_id")
      .eq("author_id", actor.authorId)
      .order("title")
      .returns<{ id: string; title: string; pen_name_id: string | null }[]>(),
  ]);
  const penNameList = penNames ?? [];
  if (penNameList.length === 0) redirect(LIBRUM_HOME);

  const initial: DetailsFormValues = {
    title: "",
    subtitle: "",
    language: "sq",
    seriesId: "",
    seriesPosition: "",
    editionNumber: "",
    penNameId: penNameList[0].id,
    description: "",
    isAdult: false,
    readingAge: "",
    bookType: "",
    categories: [],
    keywords: "",
    contributors: [],
    rightsBasis: "",
    originalAuthor: "",
    originalTitle: "",
    onlyOnLibrum: false,
  };

  return (
    <BookEditorShell
      bookId={null}
      heading="Libër i ri"
      statusLabel="Draft i ri"
      tab="details"
      done={{ details: false, content: false, pricing: false }}
      error={pageErrorMessage(rawError)}
      success={null}
      backHref={LIBRUM_HOME}
      backLabel="Librum's books"
      notice={<LibrumEditingNotice />}
      editorBase={actor.base}
    >
      <BookDetailsForm
        action={saveLibrumBookDetails.bind(null, null)}
        initial={initial}
        locked={false}
        lockedPenName={null}
        penNames={penNameList}
        series={series ?? []}
        createSeriesAction={createLibrumSeriesFromEditor}
        penNamesHref={LIBRUM_HOME}
        penNamesLabel={LIBRUM_HOME_LABEL}
      />
    </BookEditorShell>
  );
}
