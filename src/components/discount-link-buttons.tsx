"use client";

import { useEffect, useState } from "react";

// X4 (Renato 2026-11-30): "Kopjo lidhjen" and "WhatsApp" for one
// discount code in Paneli › Zbritjet. WhatsApp is a plain wa.me link
// (nothing from WhatsApp loads on Librum). Without JavaScript, Kopjo
// lidhjen is a plain link to the book page with the code.

const BUTTON_CLASSES =
  "focus-ring inline-flex min-h-9 items-center rounded-control border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-hover pointer-coarse:min-h-11";

export function DiscountLinkButtons({ url, whatsapp, code }: { url: string; whatsapp: string; code: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={url}
        aria-label={`Kopjo lidhjen me kodin ${code}`}
        className={BUTTON_CLASSES}
        onClick={(event) => {
          event.preventDefault();
          if (!navigator.clipboard?.writeText) {
            setCopyState("failed");
            return;
          }
          navigator.clipboard.writeText(url).then(
            () => setCopyState("copied"),
            () => setCopyState("failed"),
          );
        }}
      >
        Kopjo lidhjen
      </a>
      <a
        href={whatsapp}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Ndajeni kodin ${code} në WhatsApp`}
        className={BUTTON_CLASSES}
      >
        WhatsApp
      </a>
      <span role="status" className="text-xs break-all text-muted">
        {copyState === "copied" ? "Lidhja u kopjua." : copyState === "failed" ? `Nuk u kopjua. Lidhja: ${url}` : ""}
      </span>
    </div>
  );
}
