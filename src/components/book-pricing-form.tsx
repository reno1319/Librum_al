"use client";

import { useState } from "react";
import Link from "next/link";
import { AlbanianDateSelect } from "@/components/albanian-date-select";
import {
  PAYMENT_DETAILS_TODO_LABEL,
  PAYMENT_DETAILS_TODO_TAB,
  PAYMENT_PAGE_PATH,
} from "@/app/(public)/dashboard/payment/payment-logic";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import {
  EDITOR_CONTROL_CLASSES,
  EDITOR_FIELD_CLASSES,
  EDITOR_HINT_CLASSES,
  EDITOR_LABEL_CLASSES,
  EditorActionBar,
  EditorSection,
} from "@/components/book-editor-ui";
import { groupAllDigits } from "@/lib/catalog-price";
import {
  CONTENT_MISSING_SECTION,
  editorMissingPath,
  AUTHOR_BOOKS_BASE,
  type EditorBase,
  EDITOR_TABS,
  LIVE_SAVE_BUTTON,
  MISSING_FOR_SEND_MESSAGE,
  NO_CHANGES_TO_SEND_NOTE,
  SEND_CHANGES_BUTTON,
  type EditorTab,
} from "@/lib/book-editor-copy";
import { PRICE_CHANGE_CONFIRM_FIELD, priceChangeConfirmText } from "@/lib/price-change-confirm";
import { saleLockedPriceLine } from "@/lib/book-sale";
import {
  ACCEPT_TERMS_FIELD,
  ACCEPT_TERMS_LINK_TEXT,
  ACCEPT_TERMS_TEXT_BEFORE_LINK,
  BUYING_OPENS_SOON_LINE,
  FREE_BOOK_LINE,
  PAID_PUBLISHING_CLOSED_LINE,
  PREVIEW_EMPTY_LINE,
  PREVIEW_TOO_LOW_LINE,
  PRICE_FIELD,
  PRICE_FREE_LABEL,
  PRICE_FREE_SUBLINE,
  PRICE_HINT,
  PRICE_INPUT_LABEL,
  PRICE_MODE_FIELD,
  PRICE_PAID_LABEL,
  PRICE_PAID_SUBLINE,
  PRICING_PRICE_HELP,
  PRICING_WHERE_HEADING,
  PRICING_WHERE_LINE,
  PUBLIC_DOMAIN_FREE_ONLY_NOTE,
  PUBLISH_APPROVED_BUTTON,
  PUBLISH_APPROVED_NOTE,
  ROYALTY_HEADING,
  ROYALTY_PERCENT_LABEL,
  ROYALTY_RATES_LINE,
  ROYALTY_TAX_LINE,
  ROYALTY_TOTAL_LABEL,
  SEND_FOR_REVIEW_BUTTON,
  TERMS_PAGE_PATH,
  WORLDWIDE_RIGHTS_FIELD,
  WORLDWIDE_RIGHTS_TEXT,
  formatShareMinor,
  royaltyPreview,
  type PriceMode,
} from "@/lib/book-pricing";
import {
  PREORDER_SEND_NOTE,
  RELEASE_DATE_FIELD,
  RELEASE_DATE_LABEL,
  RELEASE_DATE_TODO_LABEL,
  RELEASE_HEADING,
  RELEASE_MODE_FIELD,
  RELEASE_NOW_LABEL,
  RELEASE_NOW_SUBLINE,
  RELEASE_PREORDER_LABEL,
  RELEASE_PREORDER_SUBLINE,
  releaseDateHint,
  type ReleaseMode,
} from "@/lib/preorders";

// BD15 P4: the new editor's Pricing tab (PLAN-BD15-r1 §2.5; mockup
// "Çmimi"). A client form only for the live royalty preview; every rule
// is decided again by saveBookPricing on the server.
//
// The two ticks are never pre-ticked (Renato 11-04, Q2 a): each send
// asks for them again and records them.

// D1 (mockup v5): the editor's shared look (book-editor-ui.tsx). The
// two ticks count live (Renato 11-04, a): the to-do list names each
// unticked box, and the send button stays a dashed outline with
// "Plotësoni N gjëra më lart" until nothing is missing. The server
// still checks both ticks and every tab (saveBookPricing).
const CHOICE_CLASSES =
  "flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-control bg-surface px-3.5 py-3 has-checked:border-2 has-checked:border-primary has-checked:bg-author-tint has-checked:px-[13px] has-checked:py-[11px]";
const TICK_CLASSES = "flex cursor-pointer items-start gap-2.5 text-sm sm:items-center";
const TICK_INPUT_CLASSES = "focus-ring mt-0.5 h-[18px] w-[18px] shrink-0 accent-primary sm:mt-0";

// The to-do lines for the two ticks on this tab.
export const WORLDWIDE_TODO_LABEL = "Të drejtat për shitje në të gjithë botën";
export const TERMS_TODO_LABEL = "Kushtet e Librum";
// A pre-order date outside the window shown under the field.
export const RELEASE_DATE_OUTSIDE_MESSAGE = "Zgjidhni një datë brenda kufijve më sipër.";

// BD16 P2: preorderOptional -- not needed for a pre-order listing (the
// manuscript may come later, D5).
export type PricingMissing = { tab: EditorTab; label: string; preorderOptional?: boolean };

// BD16 P2: the draft's "Kur del libri" choice. null: not offered (a live
// book or pre-order, or the database has no pre-orders yet); note: shown
// instead of the choice when this book can't be a pre-order.
export type PricingRelease =
  | {
      available: true;
      initialMode: ReleaseMode;
      initialDate: string;
      window: { min: string; max: string };
    }
  | { available: false; note: string };

// BUILD 3: `place` replaces the tab name in brackets for an item that
// lives outside the editor (the Payment & tax page), and `external`
// makes it a page link instead of a jump to a box on this tab.
export type PricingTodo = { key: string; label: string; tab: EditorTab; href: string; place?: string; external?: true };

// A missing item's link: its tab with the "show missing" flag, and for
// the Content tab the box it is in.
function missingItemHref(bookId: string, m: PricingMissing, base: EditorBase): string {
  const section = m.tab === "content" ? CONTENT_MISSING_SECTION[m.label] : undefined;
  return `${editorMissingPath(bookId, m.tab, base)}${section ? `#${section}` : ""}`;
}

/**
 * Everything still missing before "Send": the other tabs' gaps (linked
 * to their tab, which then marks them red -- upload notes 2), then each
 * unticked box on this tab (linked to the box).
 */
export function pricingTodo(
  bookId: string,
  missing: PricingMissing[],
  ticks: { worldwide: boolean; terms: boolean },
  base: EditorBase = AUTHOR_BOOKS_BASE,
): PricingTodo[] {
  return [
    ...missing.map((m) => ({ key: `${m.tab}-${m.label}`, label: m.label, tab: m.tab, href: missingItemHref(bookId, m, base) })),
    ...(ticks.worldwide
      ? []
      : [{ key: "tick-worldwide", label: WORLDWIDE_TODO_LABEL, tab: "pricing" as const, href: "#pricing-worldwide" }]),
    ...(ticks.terms ? [] : [{ key: "tick-terms", label: TERMS_TODO_LABEL, tab: "pricing" as const, href: "#pricing-terms-tick" }]),
  ];
}

/** The line under the send button while something is missing. */
export function pricingTodoNote(count: number): string | undefined {
  if (count === 0) return undefined;
  return `Plotësoni ${count} ${count === 1 ? "gjë" : "gjëra"} më lart`;
}

export function BookPricingForm({
  action,
  bookId,
  initialPriceAll,
  freeOnly,
  paidPublishingAvailable,
  checkoutAvailable,
  approvalValid,
  title,
  byline,
  missing,
  live = null,
  sendRefusedNote = null,
  release = null,
  paymentDetailsMissing = false,
  editorBase = AUTHOR_BOOKS_BASE,
  paymentDetailsHref = PAYMENT_PAGE_PATH,
  priceLockedBySale = null,
}: {
  // P7 (sp2 a): a sale is set (planned or on) until this last day; the
  // normal price can't change meanwhile (the database refuses it too).
  priceLockedBySale?: string | null;
  release?: PricingRelease | null;
  // BUILD 3 (sg1 a): the author's Payment & tax details are not
  // complete. A PAID book then has one more to-do; a free one does not.
  paymentDetailsMissing?: boolean;
  // PUB build 1: the same form in Admin for a Librum book -- the to-do
  // links' editor address, and where its Payment & tax details are.
  editorBase?: EditorBase;
  paymentDetailsHref?: string;
  action: (formData: FormData) => void | Promise<void>;
  // BD15 P5b-2: a live book -- its saved price (a new one needs the tick
  // under the price, LIVE-PRICE-CONFIRM-1) and whether it has waiting
  // changes to send. The button sends them; the book stays live.
  // BD16 P2: confirmPrice false for a live pre-order -- nobody has
  // bought it, so a new price needs no tick (isLivePriceChange).
  live?: { currentPriceAll: number | null; hasChanges: boolean; confirmPrice?: boolean } | null;
  bookId: string;
  initialPriceAll: number | null;
  // Public-domain book: "Falas" only.
  freeOnly: boolean;
  paidPublishingAvailable: boolean;
  checkoutAvailable: boolean;
  // Librum's approval still matches the files: the button publishes.
  approvalValid: boolean;
  title: string;
  // The author name readers see (original author or pen name).
  byline: string;
  // What the other tabs still need before sending.
  missing: PricingMissing[];
  // BD15 P5b-3a (Renato 11-04, Q2 a): a taken-down book -- its price
  // still saves, but it cannot be sent; this note stands under the
  // blocked button. The server refuses the send on its own.
  sendRefusedNote?: string | null;
}) {
  const [mode, setMode] = useState<PriceMode | null>(
    freeOnly ? "free" : initialPriceAll === null ? null : initialPriceAll === 0 ? "free" : "paid",
  );
  const [price, setPrice] = useState(initialPriceAll && initialPriceAll > 0 ? String(initialPriceAll) : "");
  const preview = royaltyPreview(mode, price);
  const readerPrice =
    mode === "free" ? PRICE_FREE_LABEL : preview.kind === "paid" ? `${groupAllDigits(preview.priceAll)} lekë` : "—";

  // Upload notes 2 (Enkelejd 11-06): after a click on the blocked send
  // button, what is missing on this tab is outlined red.
  const [showMissing, setShowMissing] = useState(false);
  const [worldwide, setWorldwide] = useState(false);
  const [terms, setTerms] = useState(false);
  const [releaseMode, setReleaseMode] = useState<ReleaseMode>(release?.available ? release.initialMode : "now");
  const [releaseDate, setReleaseDate] = useState(release?.available ? release.initialDate : "");
  const preorder = release?.available === true && releaseMode === "preorder";
  // Upload notes 2, audit A r1 N2: a date outside the allowed window (typed
  // by hand, or an earlier date the window has since passed) is refused by
  // the server, so it counts as missing here too, like an empty one.
  const releaseDateOutside =
    preorder &&
    release?.available === true &&
    releaseDate !== "" &&
    (releaseDate < release.window.min || releaseDate > release.window.max);
  const todo = [
    ...pricingTodo(bookId, preorder ? missing.filter((m) => !m.preorderOptional) : missing, { worldwide, terms }, editorBase),
    ...(preorder && (releaseDate === "" || releaseDateOutside)
      ? [{ key: "release-date", label: RELEASE_DATE_TODO_LABEL, tab: "pricing" as const, href: "#pricing-release-date" }]
      : []),
    ...(mode === "paid" && paymentDetailsMissing
      ? [
          {
            key: "payment-details",
            label: PAYMENT_DETAILS_TODO_LABEL,
            tab: "pricing" as const,
            href: paymentDetailsHref,
            place: PAYMENT_DETAILS_TODO_TAB,
            external: true as const,
          },
        ]
      : []),
  ];
  // BD16 P2: a pre-order listing always goes to review, even when an
  // earlier approval still matches (the server sends it the same way).
  const publishesNow = approvalValid && !preorder;
  const sendLabel = live ? SEND_CHANGES_BUTTON : publishesNow ? PUBLISH_APPROVED_BUTTON : SEND_FOR_REVIEW_BUTTON;
  // The price this form would save, for a live book's confirm tick.
  const newPriceAll = mode === "free" ? 0 : preview.kind === "paid" ? preview.priceAll : null;
  const priceChanging =
    live !== null && live.confirmPrice !== false && newPriceAll !== null && newPriceAll !== live.currentPriceAll;
  const sendBlocked = sendRefusedNote !== null || todo.length > 0 || (live !== null && !live.hasChanges);
  const todoNoteShown = sendRefusedNote === null && !(live !== null && !live.hasChanges) && todo.length > 0;
  const sendNote =
    sendRefusedNote ??
    (live !== null && !live.hasChanges ? NO_CHANGES_TO_SEND_NOTE : pricingTodoNote(todo.length));
  const markWorldwide = showMissing && !worldwide;
  const markTerms = showMissing && !terms;
  const markReleaseDate = showMissing && preorder && (releaseDate === "" || releaseDateOutside);

  // The first missing thing on this tab gets the focus; anything else
  // missing is on another tab, so the to-do list does.
  const showWhatIsMissing = () => {
    if (todo.length === 0) return;
    setShowMissing(true);
    const first = todo.find((m) => m.tab === "pricing" && !m.external);
    const target = document.getElementById(first ? first.href.slice(1) : "pricing-todo");
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  };

  return (
    <form action={action} className="mt-2 flex flex-col gap-2">
      <UnsavedChangesGuard />
      <EditorSection
        id="pricing-where"
        title={PRICING_WHERE_HEADING}
        help={PRICING_WHERE_LINE}
        invalid={markWorldwide ? MISSING_FOR_SEND_MESSAGE : undefined}
      >
        <label className={TICK_CLASSES}>
          <input
            id="pricing-worldwide"
            data-unsaved-ignore
            aria-invalid={markWorldwide ? true : undefined}
            type="checkbox"
            name={WORLDWIDE_RIGHTS_FIELD}
            checked={worldwide}
            onChange={(e) => setWorldwide(e.target.checked)}
            className={TICK_INPUT_CLASSES}
          />
          <span>{WORLDWIDE_RIGHTS_TEXT}.</span>
        </label>
      </EditorSection>

      <EditorSection id="pricing-price" title="Çmimi" help={freeOnly ? undefined : PRICING_PRICE_HELP}>
        {freeOnly ? (
          <>
            <input type="hidden" name={PRICE_MODE_FIELD} value="free" />
            <p className="font-semibold">{PRICE_FREE_LABEL}</p>
            <p className="text-sm text-muted">{PUBLIC_DOMAIN_FREE_ONLY_NOTE}</p>
          </>
        ) : (
          <>
            <fieldset className="m-0 grid gap-2.5 border-0 p-0 sm:grid-cols-2">
              <legend className="sr-only">Çmimi</legend>
              {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- false alarm: the label wraps its radio <input>; its text sits one level deeper than the checker looks */}
              <label className={CHOICE_CLASSES}>
                <input
                  type="radio"
                  name={PRICE_MODE_FIELD}
                  value="paid"
                  checked={mode === "paid"}
                  disabled={!!priceLockedBySale && mode !== "paid"}
                  onChange={() => setMode("paid")}
                  className="focus-ring h-[18px] w-[18px] shrink-0 accent-primary"
                />
                <span>
                  <span className="block font-semibold">{PRICE_PAID_LABEL}</span>
                  <small className="block text-[13px] text-muted">{PRICE_PAID_SUBLINE}</small>
                </span>
              </label>
              {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- false alarm: the label wraps its radio <input>; its text sits one level deeper than the checker looks */}
              <label className={CHOICE_CLASSES}>
                <input
                  type="radio"
                  name={PRICE_MODE_FIELD}
                  value="free"
                  checked={mode === "free"}
                  disabled={!!priceLockedBySale && mode !== "free"}
                  onChange={() => setMode("free")}
                  className="focus-ring h-[18px] w-[18px] shrink-0 accent-primary"
                />
                <span>
                  <span className="block font-semibold">{PRICE_FREE_LABEL}</span>
                  <small className="block text-[13px] text-muted">{PRICE_FREE_SUBLINE}</small>
                </span>
              </label>
            </fieldset>
            {mode === "paid" && (
              <label className={EDITOR_FIELD_CLASSES}>
                <span className={EDITOR_LABEL_CLASSES}>{PRICE_INPUT_LABEL}</span>
                <span className="flex items-center gap-2">
                  <input
                    name={PRICE_FIELD}
                    type="text"
                    inputMode="numeric"
                    value={price}
                    readOnly={!!priceLockedBySale}
                    onChange={(e) => setPrice(e.target.value)}
                    className={`${EDITOR_CONTROL_CLASSES} max-w-32 text-right read-only:bg-background read-only:text-muted`}
                  />
                  <span aria-hidden="true">lekë</span>
                </span>
                <span className={EDITOR_HINT_CLASSES}>
                  {priceLockedBySale ? saleLockedPriceLine(priceLockedBySale) : PRICE_HINT}
                </span>
              </label>
            )}
            {mode === "paid" && !paidPublishingAvailable && (
              <p className="text-sm text-muted">{PAID_PUBLISHING_CLOSED_LINE}</p>
            )}
            {mode === "paid" && paidPublishingAvailable && !checkoutAvailable && (
              <p className="text-sm text-muted">{BUYING_OPENS_SOON_LINE}</p>
            )}
          </>
        )}
      </EditorSection>

      {priceChanging && (
        // Keyed by the new price, so a tick given for one price is
        // cleared when the price changes again.
        <label key={newPriceAll} className={`${TICK_CLASSES} rounded-lg border border-border bg-surface px-4 py-3`}>
          <input
            type="checkbox"
            name={PRICE_CHANGE_CONFIRM_FIELD}
            value={String(newPriceAll)}
            required
            className={TICK_INPUT_CLASSES}
          />
          <span>{priceChangeConfirmText(live.currentPriceAll, newPriceAll)}</span>
        </label>
      )}

      <EditorSection id="pricing-royalty" title={ROYALTY_HEADING} live>
        {preview.kind === "free" ? (
          <>
            <p className="font-semibold">Libër falas · 0 lekë</p>
            <p className="text-sm text-muted">{FREE_BOOK_LINE}</p>
          </>
        ) : preview.kind === "empty" ? (
          <p className="text-sm text-muted">{PREVIEW_EMPTY_LINE}</p>
        ) : preview.kind === "too_low" ? (
          <p className="text-sm text-muted">{PREVIEW_TOO_LOW_LINE}</p>
        ) : (
          <>
            <p className="text-sm text-foreground">{ROYALTY_TAX_LINE}</p>
            <dl className="grid w-fit grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-[15px] tabular-nums">
              <dt className="text-muted">Çmimi për lexuesin</dt>
              <dd className="m-0 text-right">{groupAllDigits(preview.priceAll)} lekë</dd>
              <dt className="text-muted">{ROYALTY_PERCENT_LABEL}</dt>
              <dd className="m-0 text-right">{preview.percent}%</dd>
              <dt className="border-t border-border pt-1.5 font-bold">{ROYALTY_TOTAL_LABEL}</dt>
              <dd className="m-0 border-t border-border pt-1.5 text-right font-bold">
                {formatShareMinor(preview.authorMinor)}
              </dd>
            </dl>
            <p className="text-[13px] text-muted">{ROYALTY_RATES_LINE}</p>
            {preview.upsell && (
              <p className="text-sm">
                Me {groupAllDigits(preview.upsell.priceAll)} lekë do të merrnit {formatShareMinor(preview.upsell.authorMinor)}{" "}
                për çdo shitje ({preview.upsell.percent}%).
              </p>
            )}
          </>
        )}
      </EditorSection>

      {release && (
        <EditorSection id="pricing-release" title={RELEASE_HEADING}>
          {!release.available ? (
            <>
              <input type="hidden" name={RELEASE_MODE_FIELD} value="now" />
              <p className="text-sm text-muted">{release.note}</p>
            </>
          ) : (
            <>
              <fieldset className="m-0 grid gap-2.5 border-0 p-0 sm:grid-cols-2">
                <legend className="sr-only">{RELEASE_HEADING}</legend>
                {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- false alarm: the label wraps its radio <input>; its text sits one level deeper than the checker looks */}
              <label className={CHOICE_CLASSES}>
                  <input
                    type="radio"
                    name={RELEASE_MODE_FIELD}
                    value="now"
                    checked={releaseMode === "now"}
                    onChange={() => setReleaseMode("now")}
                    className="focus-ring h-[18px] w-[18px] shrink-0 accent-primary"
                  />
                  <span>
                    <span className="block font-semibold">{RELEASE_NOW_LABEL}</span>
                    <small className="block text-[13px] text-muted">{RELEASE_NOW_SUBLINE}</small>
                  </span>
                </label>
                {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- false alarm: the label wraps its radio <input>; its text sits one level deeper than the checker looks */}
              <label className={CHOICE_CLASSES}>
                  <input
                    type="radio"
                    name={RELEASE_MODE_FIELD}
                    value="preorder"
                    checked={releaseMode === "preorder"}
                    onChange={() => setReleaseMode("preorder")}
                    className="focus-ring h-[18px] w-[18px] shrink-0 accent-primary"
                  />
                  <span>
                    <span className="block font-semibold">{RELEASE_PREORDER_LABEL}</span>
                    <small className="block text-[13px] text-muted">{RELEASE_PREORDER_SUBLINE}</small>
                  </span>
                </label>
              </fieldset>
              {releaseMode === "preorder" && (
                <div className={EDITOR_FIELD_CLASSES}>
                  <span className={EDITOR_LABEL_CLASSES}>{RELEASE_DATE_LABEL}</span>
                  <AlbanianDateSelect
                    id="pricing-release-date"
                    label={RELEASE_DATE_LABEL}
                    name={RELEASE_DATE_FIELD}
                    defaultValue={releaseDate}
                    min={release.window.min}
                    max={release.window.max}
                    onChange={setReleaseDate}
                    invalid={markReleaseDate}
                  />
                  <span className={EDITOR_HINT_CLASSES}>{releaseDateHint(release.window)}</span>
                  {markReleaseDate && (
                    <span className="text-sm font-medium text-red-800">
                      {releaseDateOutside ? RELEASE_DATE_OUTSIDE_MESSAGE : MISSING_FOR_SEND_MESSAGE}
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </EditorSection>
      )}

      <EditorSection id="pricing-reader" title="Si do ta shohin lexuesit">
        <div>
          <p className="font-serif text-lg">{title}</p>
          <p className="text-[13px] text-muted">{byline}</p>
          <p className="mt-1.5 font-semibold">{readerPrice}</p>
        </div>
      </EditorSection>

      <EditorSection id="pricing-terms" title="Kushtet" invalid={markTerms ? MISSING_FOR_SEND_MESSAGE : undefined}>
        <label className={TICK_CLASSES}>
          <input
            id="pricing-terms-tick"
            data-unsaved-ignore
            aria-invalid={markTerms ? true : undefined}
            type="checkbox"
            name={ACCEPT_TERMS_FIELD}
            checked={terms}
            onChange={(e) => setTerms(e.target.checked)}
            className={TICK_INPUT_CLASSES}
          />
          <span>
            {ACCEPT_TERMS_TEXT_BEFORE_LINK}{" "}
            <Link href={TERMS_PAGE_PATH} target="_blank" rel="noopener" className="font-medium text-primary underline">
              {ACCEPT_TERMS_LINK_TEXT}
              <span className="sr-only"> (hapet në një skedë të re)</span>
            </Link>
            .
          </span>
        </label>
      </EditorSection>

      {todo.length > 0 && (
        <div
          id="pricing-todo"
          tabIndex={-1}
          className="focus-ring rounded-lg border border-[#eadfb8] bg-reader-tint px-4 py-3.5 text-sm"
          role="status"
        >
          <p className="font-semibold">Para dërgimit plotësoni:</p>
          <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-[18px]">
            {todo.map((m) => (
              <li key={m.key}>
                {m.tab === "pricing" && !m.external ? (
                  <a href={m.href} className="text-primary underline">
                    {m.label}
                  </a>
                ) : (
                  <Link href={m.href} className="text-primary underline">
                    {m.label}
                  </Link>
                )}{" "}
                <span className="text-muted">({m.place ?? EDITOR_TABS.find((t) => t.key === m.tab)?.label})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <EditorActionBar
        backLabel="Përmbajtja"
        primaryLabel={sendLabel}
        primaryIntent="send"
        primaryBlocked={sendBlocked}
        onBlockedClick={showWhatIsMissing}
        primaryNote={sendNote}
        primaryNoteHref={todoNoteShown ? "#pricing-todo" : undefined}
        saveLabel={live ? LIVE_SAVE_BUTTON : undefined}
        extra={
          publishesNow ? (
            <p className="text-sm text-muted sm:text-right">{PUBLISH_APPROVED_NOTE}</p>
          ) : preorder ? (
            <p className="text-sm text-muted sm:text-right">{PREORDER_SEND_NOTE}</p>
          ) : undefined
        }
      />
    </form>
  );
}
