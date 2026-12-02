import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookSaleForm } from "./book-sale-form";
import { SalePriceBox, SalePriceCompact, CardPrice } from "./sale-price";
import type { SaleState } from "@/lib/book-sale";

// P7a: the sale box (editor in Albanian, Admin in English) and the sale
// price on the book page, as in pictures r1.

const NO_SALE: SaleState = { normalPriceAll: 399, earliestFirstDay: "2026-11-28", sale: null };
const ON: SaleState = {
  normalPriceAll: 399,
  earliestFirstDay: "2026-11-28",
  sale: { salePriceAll: 299, firstDay: "2026-11-28", lastDay: "2026-12-05", setBy: "author", status: "on" },
};
const STAFF_PLANNED: SaleState = {
  normalPriceAll: 399,
  earliestFirstDay: "2026-11-28",
  sale: { salePriceAll: 149, firstDay: "2026-12-01", lastDay: "2026-12-05", setBy: "staff", status: "planned" },
};

function render(mode: "author" | "staff", state: SaleState, message: { kind: "ok" | "error"; text: string } | null = null) {
  return renderToStaticMarkup(
    createElement(BookSaleForm, { mode, state, today: "2026-11-28", saveAction: async () => undefined, endAction: async () => undefined, message }),
  );
}

describe("BookSaleForm", () => {
  it("no sale: the author's empty form, first day today, Albanian", () => {
    const html = render("author", NO_SALE);
    expect(html).toContain("Ofertë");
    expect(html).toContain("Ulni çmimin për disa ditë.");
    expect(html).toContain('name="salePrice"');
    // dt1 b: Dita · Muaji · Viti dropdowns, the ISO day in a hidden input.
    expect(html).not.toContain('type="date"');
    expect(html).toContain('role="group" aria-label="Dita e parë"');
    expect(html).toContain('role="group" aria-label="Dita e fundit"');
    expect(html).toContain('<option value="28" selected="">28</option>');
    expect(html).toContain('<option value="11" selected="">nëntor</option>');
    expect(html).toContain('<input type="hidden" name="saleFirstDay" value="2026-11-28"/>');
    expect(html).toContain('<input type="hidden" name="saleLastDay" value=""/>');
    expect(html).toContain("Ruaj ofertën");
    expect(html).not.toContain("data-sale-summary");
    expect(html).not.toContain("më së shpejti");
  });

  it("no sale yet allowed: says the earliest day and starts the first day there", () => {
    const html = render("author", { ...NO_SALE, earliestFirstDay: "2026-12-20" });
    expect(html).toContain("Kjo ofertë mund të nisë më së shpejti më 20 dhjetor");
    expect(html).toContain('<input type="hidden" name="saleFirstDay" value="2026-12-20"/>');
  });

  // Audit C r1 N2: the last day still ends at first + 29 days. The
  // dropdowns carry no max attribute, so this reads the years offered:
  // first 2 Dec allows up to 31 Dec (no 2027), first 3 Dec up to 1 Jan 2027.
  it("the last day's window is the first day + 29 days", () => {
    const lastDayYears = (first: string) => {
      const html = render("author", { ...NO_SALE, earliestFirstDay: first });
      const last = html.slice(html.indexOf('aria-label="Dita e fundit"'));
      return last.slice(last.indexOf('aria-label="Viti"'), last.indexOf("</select>", last.indexOf('aria-label="Viti"')));
    };
    expect(lastDayYears("2026-12-02")).not.toContain('value="2027"');
    expect(lastDayYears("2026-12-03")).toContain('<option value="2027">2027</option>');
  });

  it("Admin, no sale: the date dropdowns are in English (English in Admin, 12-02)", () => {
    const html = render("staff", NO_SALE);
    expect(html).toContain('role="group" aria-label="First day"');
    expect(html).toContain('role="group" aria-label="Last day"');
    expect(html).toContain('<select aria-label="Day"');
    expect(html).toContain('<option value="11" selected="">November</option>');
    expect(html).not.toContain("Dita");
    expect(html).not.toContain("nëntor");
    expect(html).toContain('<input type="hidden" name="saleFirstDay" value="2026-11-28"/>');
  });

  it("a running sale: summary, end button, first day fixed and still sent", () => {
    const html = render("author", ON);
    expect(html).toContain("Oferta po zbatohet: 299 lekë (−25%), 28 nëntor – 5 dhjetor");
    expect(html).toContain("Gjatë ofertës: honorari 70%");
    expect(html).toContain("Mbyll ofertën tani");
    const firstDay = html.slice(html.indexOf('aria-label="Dita e parë"'), html.indexOf('aria-label="Dita e fundit"'));
    expect(firstDay.match(/<select [^>]*disabled=""/g)).toHaveLength(3);
    expect(html.match(/name="saleFirstDay"/g)).toHaveLength(1);
    expect(html).toContain('type="hidden" name="saleFirstDay" value="2026-11-28"');
    expect(html).toContain("Ruaj ndryshimet e ofertës");
  });

  it("a staff sale: the author can cancel it but sees no form", () => {
    const html = render("author", STAFF_PLANNED);
    expect(html).toContain("Oferta e planifikuar: 149 lekë (−62%), 1–5 dhjetor");
    expect(html).toContain("Këtë ofertë e vendosi Librum.");
    expect(html).toContain("Gjatë ofertës: honorari 50%");
    expect(html).toContain("Anulo ofertën");
    expect(html).not.toContain('name="salePrice"');
  });

  it("Admin, an author's sale (1b): staff can end it but see no form", () => {
    const html = render("staff", ON);
    expect(html).toContain("Sale on: 299 lek (−25%), 28 Nov – 5 Dec");
    expect(html).toContain("Set by the author. Staff can end it early, not change it.");
    expect(html).toContain("End the sale now");
    expect(html).not.toContain('name="salePrice"');
  });

  it("Admin: English, staff can change a staff sale", () => {
    const html = render("staff", STAFF_PLANNED, { kind: "ok", text: "Sale saved." });
    expect(html).toContain("Sale price");
    expect(html).toContain("Sale planned: 149 lek (−62%), 1–5 Dec");
    expect(html).toContain("During the sale the author gets 50%");
    expect(html).toContain("Cancel the sale");
    expect(html).toContain('name="salePrice" value="149"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Sale saved.");
    expect(html).not.toContain("Ofertë");
  });
});

describe("sale price", () => {
  const sale = { salePriceAll: 299, normalPriceAll: 399, endsOn: "2026-12-05", percentOff: 25 };

  it("the book page box", () => {
    const html = renderToStaticMarkup(createElement(SalePriceBox, { sale }));
    expect(html).toContain(">Ofertë<");
    expect(html).toContain("−25%");
    expect(html).toContain("299 lekë");
    expect(html).toContain("Çmimi i zakonshëm: <s>399 lekë</s>");
    expect(html).toContain("Oferta mbaron më 5 dhjetor");
  });

  it("compact: the phone bar has no percent; a struck price is named for screen readers", () => {
    const bar = renderToStaticMarkup(createElement(SalePriceCompact, { sale, percent: false }));
    expect(bar).not.toContain("−25%");
    expect(bar).toContain("299 lekë");
    expect(bar).toContain('<span class="sr-only">Çmimi i zakonshëm: </span>399 lekë');
    const card = renderToStaticMarkup(createElement(CardPrice, { book: { price_all: 399, sale_price_all: 299, sale_ends_on: "2026-12-05" } }));
    expect(card).toContain("−25%");
    expect(renderToStaticMarkup(createElement(CardPrice, { book: { price_all: 399 } }))).toBe("399 lekë");
  });
});
