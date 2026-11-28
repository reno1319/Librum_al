"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseSaleResult, readSaleForm } from "@/lib/book-sale-server";

// P7 (bp12 b): the author's sale, from the editor's Pricing tab. The
// database functions check everything (who, which book, every rule of
// sp2-sp9) and answer one word; this only passes the form on and puts
// the answer in the address for the box to show.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(bookId: string, result: string): never {
  redirect(`/dashboard/books/${bookId}/editor?tab=pricing&oferta=${encodeURIComponent(result)}#pricing-sale`);
}

async function signedIn(bookId: string) {
  if (!UUID.test(bookId)) redirect("/dashboard");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/dashboard/books/${bookId}/editor`);
  return supabase;
}

export async function saveBookSale(bookId: string, formData: FormData) {
  const supabase = await signedIn(bookId);
  const form = readSaleForm(formData);
  if (typeof form === "string") back(bookId, form);
  const { data, error } = await supabase.rpc("set_book_sale", {
    p_book_id: bookId,
    p_sale_price_all: form.priceAll,
    p_first_day: form.firstDay,
    p_last_day: form.lastDay,
  });
  if (error) {
    console.error("saveBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error");
  }
  const result = parseSaleResult(data);
  revalidatePath(`/libra/${bookId}`);
  back(bookId, result ?? "error");
}

export async function endBookSale(bookId: string) {
  const supabase = await signedIn(bookId);
  const { data, error } = await supabase.rpc("end_book_sale", { p_book_id: bookId });
  if (error) {
    console.error("endBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error");
  }
  const result = parseSaleResult(data);
  revalidatePath(`/libra/${bookId}`);
  back(bookId, result === "ok" ? "mbyll" : (result ?? "error"));
}
