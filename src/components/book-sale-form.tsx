"use client";

import { useState } from "react";
import { AlbanianDateSelect } from "@/components/albanian-date-select";
import { EditorSection, EDITOR_CONTROL_CLASSES, EDITOR_FIELD_CLASSES, EDITOR_HINT_CLASSES, EDITOR_LABEL_CLASSES } from "@/components/book-editor-ui";
import { groupAllDigits, parseCatalogPriceAll } from "@/lib/catalog-price";
import { authorShareMinor, formatShareMinor } from "@/lib/book-pricing";
import { royaltyPercentForPaidMinor, STANDARD_ROYALTY_FROM_ALL } from "@/lib/royalty";
import {
  SALE_LOW_ROYALTY_WARNING,
  SALE_MAX_DAYS,
  addDays,
  formatSaleDay,
  formatSaleDays,
  formatSaleDaysEn,
  salePercentOff,
  SALE_FIRST_DAY_FIELD,
  SALE_LAST_DAY_FIELD,
  SALE_PRICE_FIELD,
  type SaleState,
} from "@/lib/book-sale";

// P7 (item 1; bp12 b, bp15 a, sp2 a, sp4 a-sp6 a, sp9 a): the sale box.
// The author's ("Ofertë", Albanian) sits in the editor's Pricing tab
// under the price form (its own form: forms can't nest); staff get the
// same box in Admin > book, in English like the rest of Admin. Either
// side only ends (or cancels) the other side's sale (sp5 a, 1b). Every
// rule is the database's; this only explains.

const BUTTON = "focus-ring inline-flex min-h-11 items-center justify-center rounded-full px-[18px] text-sm font-medium sm:min-h-9";
const PRIMARY = `${BUTTON} border border-primary bg-primary text-primary-foreground hover:bg-primary-hover`;
const SECONDARY = `${BUTTON} border border-control bg-surface text-foreground hover:bg-surface-hover`;

type Sale = NonNullable<SaleState["sale"]>;

const COPY = {
  author: {
    title: "Ofertë",
    intro: "Ulni çmimin për disa ditë. Lexuesit shohin çmimin e zakonshëm të hequr me vijë dhe ditën kur mbaron oferta.",
    on: "Oferta po zbatohet",
    planned: "Oferta e planifikuar",
    days: formatSaleDays,
    lek: "lekë",
    byStaff: "Këtë ofertë e vendosi Librum. Mund ta mbyllni më herët, por jo ta ndryshoni.",
    byAuthor: "Çmimi i zakonshëm nuk ndryshon sa kohë ka ofertë.",
    endNow: "Mbyll ofertën tani",
    cancel: "Anulo ofertën",
    price: "Çmimi i ofertës (lekë)",
    priceHint: (n: number) => `Më pak se çmimi i zakonshëm (${groupAllDigits(n)} lekë), të paktën 99 lekë.`,
    first: "Dita e parë",
    last: "Dita e fundit",
    daysHint: `Deri në ${SALE_MAX_DAYS} ditë. Oferta nis në mesnatë të ditës së parë dhe mbaron në mesnatë pas ditës së fundit (ora e Tiranës).`,
    earliest: (d: string) =>
      ` Kjo ofertë mund të nisë më së shpejti më ${formatSaleDay(d)}: çmimi i zakonshëm duhet të mbetet i njëjtë 30 ditë para ofertës, dhe mes dy ofertave duhen 30 ditë.`,
    royalty: (p: number, share: string) => `Gjatë ofertës: honorari ${p}%, ${share} për çdo shitje.`,
    low: SALE_LOW_ROYALTY_WARNING,
    save: "Ruaj ofertën",
    saveChanges: "Ruaj ndryshimet e ofertës",
  },
  staff: {
    title: "Sale price",
    intro: "Lower the price for a few days. Readers see the normal price struck through and the sale's last day. The author can end a staff sale early, but not change it. Staff can end an author's sale, but not change it.",
    on: "Sale on",
    planned: "Sale planned",
    days: formatSaleDaysEn,
    lek: "lek",
    byStaff: "Set by staff. The author can end it early, not change it.",
    byAuthor: "Set by the author. Staff can end it early, not change it.",
    endNow: "End the sale now",
    cancel: "Cancel the sale",
    price: "Sale price (lek)",
    priceHint: (n: number) => `Below the normal price (${groupAllDigits(n)} lek), at least 99 lek.`,
    first: "First day",
    last: "Last day",
    daysHint: `Up to ${SALE_MAX_DAYS} days. Starts at midnight on the first day, ends at midnight after the last day (Tirana time).`,
    earliest: (d: string) =>
      ` Earliest first day: ${formatSaleDaysEn(d, d)} (the normal price must be unchanged for 30 days before a sale, and 30 days must pass between two sales).`,
    royalty: (p: number, share: string) => `During the sale the author gets ${p}%, ${share.replace("lekë", "lek")} per sale.`,
    low: `Under ${STANDARD_ROYALTY_FROM_ALL} lek the author's royalty is 50%, not 70%.`,
    save: "Save the sale",
    saveChanges: "Save changes to the sale",
  },
} as const;

export function BookSaleForm({
  mode,
  state,
  today,
  saveAction,
  endAction,
  message,
}: {
  mode: "author" | "staff";
  state: SaleState;
  /** Today in Tirana, "YYYY-MM-DD". */
  today: string;
  saveAction: (formData: FormData) => void | Promise<void>;
  endAction: () => void | Promise<void>;
  /** The last save's answer, from the page address. */
  message: { kind: "ok" | "error"; text: string } | null;
}) {
  const t = COPY[mode];
  const sale = state.sale;
  // sp5 a / 1b: nobody changes the other side's sale, only ends it.
  const locked = (mode === "author" && sale?.setBy === "staff") || (mode === "staff" && sale?.setBy === "author");
  const [price, setPrice] = useState(sale ? String(sale.salePriceAll) : "");
  const minFirst = sale?.status === "on" ? sale.firstDay : state.earliestFirstDay > today ? state.earliestFirstDay : today;
  const [first, setFirst] = useState(sale ? sale.firstDay : minFirst);
  const [last, setLast] = useState(sale ? sale.lastDay : "");
  const parsed = parseCatalogPriceAll(price.trim());
  const priceAll = parsed.ok && parsed.priceAll > 0 ? parsed.priceAll : null;
  const below = priceAll !== null && priceAll < state.normalPriceAll;
  const percent = priceAll !== null ? royaltyPercentForPaidMinor(priceAll * 100) : null;
  const status = message && (
    <p role="status" className={`text-sm font-medium ${message.kind === "ok" ? "text-[#2f6b4f]" : "text-red-800"}`}>
      {message.text}
    </p>
  );

  const Frame = mode === "staff" ? AdminFrame : EditorFrame;
  return (
    <Frame title={t.title}>
      {sale && <Summary sale={sale} mode={mode} state={state} endAction={endAction} />}

      {locked ? (
        status
      ) : (
        <form action={saveAction} className="flex flex-col gap-3">
          {!sale && <p className="text-sm text-foreground">{t.intro}</p>}
          <label className={EDITOR_FIELD_CLASSES}>
            <span className={EDITOR_LABEL_CLASSES}>{t.price}</span>
            <input
              name={SALE_PRICE_FIELD}
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className={`${EDITOR_CONTROL_CLASSES} max-w-40`}
            />
            <span className={EDITOR_HINT_CLASSES}>{t.priceHint(state.normalPriceAll)}</span>
          </label>
          <div className="grid gap-3">
            <div className={EDITOR_FIELD_CLASSES}>
              <span className={EDITOR_LABEL_CLASSES}>{t.first}</span>
              <AlbanianDateSelect
                label={t.first}
                name={sale?.status === "on" ? undefined : SALE_FIRST_DAY_FIELD}
                defaultValue={first}
                min={minFirst}
                disabled={sale?.status === "on"}
                onChange={setFirst}
                lang={mode === "staff" ? "en" : "sq"}
              />
              {sale?.status === "on" && <input type="hidden" name={SALE_FIRST_DAY_FIELD} value={first} />}
            </div>
            <div className={EDITOR_FIELD_CLASSES}>
              <span className={EDITOR_LABEL_CLASSES}>{t.last}</span>
              <AlbanianDateSelect
                label={t.last}
                name={SALE_LAST_DAY_FIELD}
                defaultValue={last}
                min={first && first > today ? first : today}
                max={first ? addDays(first, SALE_MAX_DAYS - 1) : undefined}
                onChange={setLast}
                lang={mode === "staff" ? "en" : "sq"}
              />
            </div>
          </div>
          <p className={EDITOR_HINT_CLASSES}>
            {t.daysHint}
            {!sale && state.earliestFirstDay > today && t.earliest(state.earliestFirstDay)}
          </p>
          {below && percent !== null && priceAll !== null && priceAll !== sale?.salePriceAll && (
            <p className="text-sm" data-sale-royalty="">
              {t.royalty(percent, formatShareMinor(authorShareMinor(priceAll)))}
            </p>
          )}
          {below && priceAll !== null && priceAll < STANDARD_ROYALTY_FROM_ALL && (
            <p className="rounded-md border-l-4 border-[#806510] bg-[#fbf6e8] px-3 py-2 text-sm" role="note">
              {t.low}
            </p>
          )}
          {status}
          <div>
            <button type="submit" className={PRIMARY}>
              {sale ? t.saveChanges : t.save}
            </button>
          </div>
        </form>
      )}
    </Frame>
  );
}

function EditorFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <EditorSection id="pricing-sale" title={title} live>
      {children}
    </EditorSection>
  );
}

// Admin's own section look (white card, serif heading), as the other
// boxes on Admin > book.
function AdminFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="pricing-sale" aria-live="polite" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5">
      <h2 id="pricing-sale" className="font-serif text-[1.375rem] font-bold text-primary">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Summary({
  sale,
  mode,
  state,
  endAction,
}: {
  sale: Sale;
  mode: "author" | "staff";
  state: SaleState;
  endAction: () => void | Promise<void>;
}) {
  const t = COPY[mode];
  return (
    <div className="rounded-md border border-[#d9d3c3] bg-background px-3.5 py-3 text-sm" data-sale-summary="">
      <p className="font-semibold">
        {sale.status === "on" ? t.on : t.planned}: {groupAllDigits(sale.salePriceAll)} {t.lek} (−
        {salePercentOff(state.normalPriceAll, sale.salePriceAll)}%), {t.days(sale.firstDay, sale.lastDay)}
      </p>
      <p className="mt-0.5 text-muted">{sale.setBy === "staff" ? t.byStaff : t.byAuthor}</p>
      <p className="mt-0.5">
        {t.royalty(royaltyPercentForPaidMinor(sale.salePriceAll * 100), formatShareMinor(authorShareMinor(sale.salePriceAll)))}
      </p>
      <form action={endAction} className="mt-2.5">
        <button type="submit" className={SECONDARY}>
          {sale.status === "on" ? t.endNow : t.cancel}
        </button>
      </form>
    </div>
  );
}
