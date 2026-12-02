"use client";

import { useEffect, useId, useRef, useState } from "react";
import { editorControlClassesFor } from "@/components/book-editor-ui";
import {
  DATE_DROPDOWN_COPY,
  monthNames,
  readDateDropdowns,
  splitIsoDate,
  yearOptions,
  type DateDropdownLang,
} from "@/lib/date-dropdowns";

// dt1 b (small notes 2026-12-02, Patch C; pictures r1 approved): a date
// as Dita · Muaji · Viti dropdowns, the same in every browser and phone
// language, replacing type="date" in the pricing form, the sale form and
// the pre-order panel. Native <select>s, so the keyboard and screen
// readers work as usual; the three sit in a named group. The form gets
// one hidden ISO "YYYY-MM-DD" input under `name`, as before. A day that
// does not exist (31 shkurt) says so under the dropdowns and is never
// sent; a half-chosen date, an empty `required` one, or a day outside
// [min, max] stops the send with the browser's own bubble, in the page's
// language, as the date box's min/max/required did.

const SELECT_PADDING = { paddingLeft: "0.75rem", paddingRight: "1.5rem" } as const;

export function AlbanianDateSelect({
  label,
  name,
  defaultValue,
  onChange,
  min,
  max,
  id,
  disabled,
  required,
  invalid = false,
  lang = "sq",
}: {
  /** The field's visible label, also the group's name for screen readers. */
  label: string;
  /** The hidden ISO input's name; none sends nothing (e.g. a locked day). */
  name?: string;
  defaultValue?: string;
  /** The ISO day once it is a real day, "" while it is not. */
  onChange?: (iso: string) => void;
  min: string;
  max?: string;
  /** On the Dita dropdown, so a jump to the field (a to-do link, focus()) lands on a real control. */
  id?: string;
  disabled?: boolean;
  required?: boolean;
  /** Outline in the error colour (the form's own message shows). */
  invalid?: boolean;
  lang?: DateDropdownLang;
}) {
  const copy = DATE_DROPDOWN_COPY[lang];
  const [parts, setParts] = useState(() => splitIsoDate(defaultValue));
  const result = readDateDropdowns(parts, { min, max }, lang);
  const years = yearOptions(min, max, parts.y);
  const messageId = useId();

  const dayRef = useRef<HTMLSelectElement>(null);
  const monthRef = useRef<HTMLSelectElement>(null);
  const yearRef = useRef<HTMLSelectElement>(null);

  // The send-stopping bubble, on the dropdown to fix.
  const blockMessage =
    result.kind === "impossible" || result.kind === "outside"
      ? result.message
      : result.kind === "partial" || (result.kind === "empty" && required)
        ? copy.pick
        : "";
  const blockOn = !blockMessage
    ? null
    : result.kind === "impossible" || result.kind === "outside" || !parts.d
      ? dayRef
      : !parts.m
        ? monthRef
        : yearRef;
  useEffect(() => {
    for (const ref of [dayRef, monthRef, yearRef]) ref.current?.setCustomValidity(ref === blockOn ? blockMessage : "");
  }, [blockOn, blockMessage]);

  const choose = (next: { d: string; m: string; y: string }) => {
    setParts(next);
    onChange?.(readDateDropdowns(next, { min, max }, lang).iso);
  };

  const shownMessage = result.kind === "impossible" ? result.message : "";
  const selectClasses = editorControlClassesFor(invalid || shownMessage !== "");
  const shared = {
    disabled,
    "aria-required": required ? true : undefined,
    "aria-invalid": invalid || shownMessage !== "" ? true : undefined,
    "aria-describedby": shownMessage ? messageId : undefined,
    className: selectClasses,
    style: SELECT_PADDING,
  } as const;

  return (
    <span className="flex flex-col gap-1">
      <span
        role="group"
        aria-label={label}
        className="grid w-full max-w-[22rem] gap-2"
        style={{ gridTemplateColumns: "5.75rem minmax(6.5rem,1fr) 6.5rem" }}
      >
        <select ref={dayRef} id={id} aria-label={copy.day} value={parts.d} onChange={(e) => choose({ ...parts, d: e.target.value })} {...shared}>
          <option value="">{copy.day}</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i} value={String(i + 1)}>
              {i + 1}
            </option>
          ))}
        </select>
        <select ref={monthRef} aria-label={copy.month} value={parts.m} onChange={(e) => choose({ ...parts, m: e.target.value })} {...shared}>
          <option value="">{copy.month}</option>
          {monthNames(lang).map((month, i) => (
            <option key={month} value={String(i + 1)}>
              {month}
            </option>
          ))}
        </select>
        <select ref={yearRef} aria-label={copy.year} value={parts.y} onChange={(e) => choose({ ...parts, y: e.target.value })} {...shared}>
          <option value="">{copy.year}</option>
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </span>
      <span id={messageId} aria-live="polite" className="text-sm font-medium text-red-800 empty:hidden">
        {shownMessage}
      </span>
      {name && <input type="hidden" name={name} value={result.iso} />}
    </span>
  );
}
