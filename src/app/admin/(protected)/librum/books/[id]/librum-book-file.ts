import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readLibrumAccount } from "@/lib/librum-publisher";
import { isOwnBookManuscriptPath } from "@/lib/book-storage-path";
import { isUuid } from "../../../books/book-admin-logic";

// PUB build 1 part 1: the editor's "Pamja paraprake" and "Shkarko
// skedarin tim" for a Librum book, for staff (the public routes serve an
// author their own book only). The caller has run
// requireStaff("books.review"); this reads, with the service-role client,
// a book of the Librum account only, and its CURRENT manuscript key only
// when it has exactly the book's own shape.
export type LibrumBookFile = {
  admin: ReturnType<typeof createAdminClient>;
  book: { id: string; title: string; original_author: string | null; pen: { id: string; name: string } | null };
  filePath: string;
};

export async function readLibrumBookFile(id: string): Promise<LibrumBookFile | null> {
  if (!isUuid(id)) return null;
  const admin = createAdminClient();
  const account = await readLibrumAccount(admin);
  if (account.kind !== "present") return null;
  const { data: book, error } = await admin
    .from("books")
    .select("id, author_id, title, file_path, original_author, pen:pen_names!books_pen_name_id_fkey(id, name)")
    .eq("id", id)
    .eq("author_id", account.profileId)
    .maybeSingle<{
      id: string;
      author_id: string;
      title: string;
      file_path: string | null;
      original_author: string | null;
      pen: { id: string; name: string } | null;
    }>();
  if (error || !book || book.id !== id || book.author_id !== account.profileId) return null;
  if (typeof book.file_path !== "string" || !isOwnBookManuscriptPath(book.file_path, book.author_id, book.id)) return null;
  return {
    admin,
    book: { id: book.id, title: book.title, original_author: book.original_author, pen: book.pen },
    filePath: book.file_path,
  };
}
