"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parseSaleResult, readSaleForm } from "@/lib/book-sale-server";
import { librumBookActor } from "@/lib/book-actor";
import { LIBRUM_BOOKS_BASE } from "@/lib/book-editor-copy";

// P7 (bp12 b): the author's sale, from the editor's Pricing tab. The
// database functions check everything (who, which book, every rule of
// sp2-sp9) and answer one word; this only passes the form on and puts
// the answer in the address for the box to show.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(bookId: string, result: string, base = "/dashboard/books"): never {
  redirect(`${base}/${bookId}/editor?tab=pricing&oferta=${encodeURIComponent(result)}#pricing-sale`);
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

// PUB part 2 (lp2-1 a): the same sale, by staff on a Librum book (Admin).
// librum_set_book_sale / librum_end_book_sale are service role only and
// answer for the Librum account's books only; the sale is the author's
// (set_by 'author'), with the staff member as who set it.
export async function saveLibrumBookSale(bookId: string, formData: FormData) {
  if (!UUID.test(bookId)) redirect("/admin/librum");
  const actor = await librumBookActor();
  const form = readSaleForm(formData);
  if (typeof form === "string") back(bookId, form, LIBRUM_BOOKS_BASE);
  const { data, error } = await actor.db.rpc("librum_set_book_sale", {
    p_book_id: bookId,
    p_sale_price_all: form.priceAll,
    p_first_day: form.firstDay,
    p_last_day: form.lastDay,
    p_actor_id: actor.staffId,
  });
  if (error) {
    console.error("saveLibrumBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error", LIBRUM_BOOKS_BASE);
  }
  const result = parseSaleResult(data);
  if (result === "ok") {
    await actor.record("librum.sale_saved", bookId, {
      sale_price_all: form.priceAll,
      first_day: form.firstDay,
      last_day: form.lastDay,
    });
  }
  revalidatePath(`/libra/${bookId}`);
  back(bookId, result ?? "error", LIBRUM_BOOKS_BASE);
}

export async function endLibrumBookSale(bookId: string) {
  if (!UUID.test(bookId)) redirect("/admin/librum");
  const actor = await librumBookActor();
  const { data, error } = await actor.db.rpc("librum_end_book_sale", { p_book_id: bookId });
  if (error) {
    console.error("endLibrumBookSale failed", { bookId, code: error.code ?? null });
    back(bookId, "error", LIBRUM_BOOKS_BASE);
  }
  const result = parseSaleResult(data);
  if (result === "ok") await actor.record("librum.sale_ended", bookId);
  revalidatePath(`/libra/${bookId}`);
  back(bookId, result === "ok" ? "mbyll" : (result ?? "error"), LIBRUM_BOOKS_BASE);
}
