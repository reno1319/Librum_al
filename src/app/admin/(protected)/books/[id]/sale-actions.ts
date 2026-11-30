"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import { parseSaleResult, readSaleForm } from "@/lib/book-sale-server";
import { isUuid } from "../book-admin-logic";

// P7 (bp12 b, sp5 a, 1b): staff set and change their own sale, and end
// or cancel any sale (an author's sale they can't change).
// requireStaff("catalog.feature") (owner and admin) keeps everyone else
// away; the database functions check the permission again, apply every
// rule and write the audit row in one transaction.

function back(bookId: string, result: string): never {
  redirect(`/admin/books/${bookId}?oferta=${encodeURIComponent(result)}#pricing-sale`);
}

export async function staffSaveBookSale(bookId: string, formData: FormData) {
  await requireStaff("catalog.feature");
  if (!isUuid(bookId)) redirect("/admin/books");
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
