"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import { parseSaleResult, readSaleForm } from "@/lib/book-sale-server";
import { isUuid } from "../book-admin-logic";
import { createAdminClient } from "@/lib/supabase/admin";
import { editorPath } from "@/lib/book-editor-copy";

// P7 (bp12 b, sp5 a, 1b): staff set and change their own sale, and end
// or cancel any sale (an author's sale they can't change).
// requireStaff("catalog.feature") (owner and admin) keeps everyone else
// away; the database functions check the permission again, apply every
// rule and write the audit row in one transaction.

function back(bookId: string, result: string): never {
  redirect(`/admin/books/${bookId}?oferta=${encodeURIComponent(result)}#pricing-sale`);
}

// sp1 a (Renato 12-04): a Librum book's sale is set only in the Librum
// editor (saved as the author's, so that editor can change it). A staff
// sale started here could only be ended there. librum_book_sale_state
// (service role, migration 20261204170000) answers a row only for a
// Librum book that can have a sale, so a row means: send staff to the
// book's Pricing tab instead. A failed read refuses (fails closed); a
// Librum book that can't have a sale gets no row, and staff_set_book_sale
// refuses every Librum book itself ('not_found', SF3N1 migration
// 20261205140000). Ending a sale here stays as it was.
async function refuseLibrumBook(bookId: string): Promise<void> {
  const { data, error } = await createAdminClient().rpc("librum_book_sale_state", { p_book_id: bookId });
  if (error) {
    console.error("staffSaveBookSale: Librum check failed", { bookId, code: error.code ?? null });
    back(bookId, "error");
  }
  if (Array.isArray(data) && data.length > 0) redirect(editorPath(bookId, "pricing", "/admin/librum/books"));
}

export async function staffSaveBookSale(bookId: string, formData: FormData) {
  await requireStaff("catalog.feature");
  if (!isUuid(bookId)) redirect("/admin/books");
  await refuseLibrumBook(bookId);
  const form = readSaleForm(formData);
  if (typeof form === "string") back(bookId, form);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_set_book_sale", {
    p_book_id: bookId,
    p_sale_price_all: form.priceAll,
    p_first_day: form.firstDay,
    p_last_day: form.lastDay,
  });
  if (error) {
    console.error("staffSaveBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error");
  }
  revalidatePath(`/libra/${bookId}`);
  back(bookId, parseSaleResult(data) ?? "error");
}

export async function staffEndBookSale(bookId: string) {
  await requireStaff("catalog.feature");
  if (!isUuid(bookId)) redirect("/admin/books");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_end_book_sale", { p_book_id: bookId });
  if (error) {
    console.error("staffEndBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error");
  }
  const result = parseSaleResult(data);
  revalidatePath(`/libra/${bookId}`);
  back(bookId, result === "ok" ? "mbyll" : (result ?? "error"));
}
