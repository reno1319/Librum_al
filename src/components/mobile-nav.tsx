"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconMenu, IconClose, IconLogout } from "@/components/icons";
import type { NavItem } from "@/components/nav-links";

// PHONE PASS (D5): the parts of a document attachOutsideTap uses (a
// fake in tests; vitest runs in node with no DOM).
export type OutsideTapDocument = Pick<Document, "addEventListener" | "removeEventListener">;

/**
 * While the menu is open: a pointerdown outside `root` (the ☰ button and
 * its panel) calls `close`. A tap on the button itself is inside, so its
 * own click still toggles. Returns the cleanup that removes the listener.
 */
export function attachOutsideTap(
  root: Pick<Node, "contains">,
  doc: OutsideTapDocument,
  close: () => void,
): () => void {
  function onPointerDown(event: Event) {
    if (!root.contains(event.target as Node | null)) close();
  }
  doc.addEventListener("pointerdown", onPointerDown);
  return () => doc.removeEventListener("pointerdown", onPointerDown);
}

// K9 (Renato 11-14, 3a): Chrome on Android offers one-tap install with a
// "beforeinstallprompt" event. We keep it and show "Instalo Librum" in the
// phone menu; Safari never fires it, so iPhone readers follow the Ndihmë
// answer instead. Not a standard DOM type yet, hence the local shape.
export type InstallPromptEvent = Event & { prompt: () => Promise<unknown> };

export type InstallWindow = Pick<Window, "addEventListener" | "removeEventListener">;

/** Keeps the browser's install offer; returns the cleanup. */
export function watchInstallPrompt(win: InstallWindow, onChange: (event: InstallPromptEvent | null) => void): () => void {
  function onOffer(event: Event) {
    event.preventDefault();
    onChange(event as InstallPromptEvent);
  }
  function onInstalled() {
    onChange(null);
  }
  win.addEventListener("beforeinstallprompt", onOffer);
  win.addEventListener("appinstalled", onInstalled);
  return () => {
    win.removeEventListener("beforeinstallprompt", onOffer);
    win.removeEventListener("appinstalled", onInstalled);
  };
}

// Mobile hamburger + menu. Isolated as its own client component (state:
// open/closed) so SiteHeader stays a server component. The logout server
// action is passed down as a prop rather than duplicated — same action the
// desktop header uses.
// NATIVE SKIN (2026-12-10): the menu is a native bottom sheet -- a modal
// <dialog> that slides up over the dimmed page, with a grabber, grouped
// rows with chevrons, and four ways to put it away: pull it down, tap the
// dimmed page, Escape or ✕. Being modal, it keeps focus inside and the
// page inert behind it while open (so attachOutsideTap, for the old
// drop-down panel, is no longer needed here).
export function MobileNav({
  items,
  loggedIn,
  accountHref,
  logoutAction,
  recoveryActive = false,
  cartCount = null,
  moreGroups = [],
  supportEmail,
  instagramHref,
  partnerHref,
}: {
  items: NavItem[];
  loggedIn: boolean;
  accountHref: string;
  logoutAction: (formData: FormData) => void | Promise<void>;
  // LAUNCH-1 P2-5: takes precedence over loggedIn -- a recovery-
  // restricted session still has loggedIn=true (a real Supabase user
  // exists), but must never show ordinary authenticated nav, nor fall
  // back to the logged-out branch's Sign up link (also a dead end
  // during recovery; see the P2-5 audit's RECOVERY_ALLOWED_PATHS trace).
  recoveryActive?: boolean;
  // CART (item 32, p1 c): the cart line, for a signed-in reader; null
  // hides it.
  cartCount?: number | null;
  // MORE NATIVE (2026-12-10): phones and tablets hide the site footer, as
  // an app has none, so its other links live here: help and legal
  // groups, the support address, Instagram, and the partner line.
  moreGroups?: { title: string; links: { href: string; label: string }[] }[];
  supportEmail?: string;
  instagramHref?: string;
  partnerHref?: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const pathname = usePathname();
  const panelId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; dy: number } | null>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const [installOffer, setInstallOffer] = useState<InstallPromptEvent | null>(null);

  useEffect(() => watchInstallPrompt(window, setInstallOffer), []);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  // Opens the sheet as a modal dialog the moment it is in the page.
  const showSheet = useCallback((dialog: HTMLDialogElement | null) => {
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Slides the sheet down, then removes it (at once under reduced motion).
  function close() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOpen(false);
      return;
    }
    setClosing(true);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 220);
  }

  async function install() {
    const offer = installOffer;
    if (!offer) return;
    // An offer can be used once; the browser fires a new one if needed.
    setInstallOffer(null);
    setOpen(false);
    await offer.prompt().catch(() => {});
  }

  // Close whenever a navigation actually happens. Adjusting state during
  // render (comparing against the last-seen pathname) rather than in a
  // useEffect, per React's guidance for resetting state on a prop change.
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setOpen(false);
    setClosing(false);
  }

  // Pulling the grabber: the sheet follows the finger down; let go past
  // 80px and it closes, short of that it springs back.
  function onGrab(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as Element).closest("button, a")) return;
    drag.current = { startY: event.clientY, dy: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPull(event: React.PointerEvent<HTMLDivElement>) {
    const pull = drag.current;
    const sheet = sheetRef.current;
    if (!pull || !sheet) return;
    pull.dy = Math.max(0, event.clientY - pull.startY);
    sheet.style.transition = "none";
    sheet.style.translate = `0 ${pull.dy}px`;
  }
  function onRelease() {
    const pull = drag.current;
    const sheet = sheetRef.current;
    drag.current = null;
    if (!pull || !sheet) return;
    sheet.style.transition = "";
    if (pull.dy > 80) close();
    else sheet.style.translate = "";
  }

  // PHONE PASS r2 (audit N2): each link and button is a 44px tap target.
  // NATIVE SKIN: a row of a grouped list -- the label, then a chevron.
  const linkClassName =
    "focus-ring flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left text-base text-foreground transition-colors active:bg-foreground/[0.06]";
  const groupClassName = "divide-y divide-border overflow-hidden rounded-card bg-surface shadow-[0_1px_2px_rgb(21_20_18/0.06)]";
  const sectionClassName = "mb-2 px-4 text-[0.75rem] font-medium tracking-[0.06em] text-muted uppercase";
  const chevron = (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 5 7 7-7 7" />
    </svg>
  );

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Mbyllni menynë" : "Hapni menynë"}
        onClick={() => setOpen((v) => !v)}
        className="focus-ring flex size-11 items-center justify-center rounded-full text-primary-foreground"
      >
        <span aria-hidden="true">
          {open ? <IconClose className="lb-spin-in size-6" /> : <IconMenu className="lb-spin-in size-6" />}
        </span>
      </button>

      {open && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- intended: a tap on the dimmed page outside the sheet closes it, as in a native app; keyboards have Escape and ✕
        <dialog
          ref={showSheet}
          id={panelId}
          aria-label="Menyja"
          data-sheet=""
          data-closing={closing ? "" : undefined}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div ref={sheetRef} data-sheet-panel="">
            <div onPointerDown={onGrab} onPointerMove={onPull} onPointerUp={onRelease} onPointerCancel={onRelease} className="sticky top-0 z-10 touch-none bg-background/95 pt-2 select-none backdrop-blur-md">
              <span aria-hidden="true" className="mx-auto block h-[5px] w-9 rounded-full bg-foreground/20" />
              <div className="flex items-center justify-between px-5 pt-3 pb-2">
                <p className="text-[1.0625rem] font-semibold text-foreground">Menyja</p>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Mbyllni menynë"
                  className="focus-ring flex size-11 items-center justify-center rounded-full text-foreground"
                >
                  <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-foreground/[0.07]">
                    <IconClose className="size-4" />
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-6 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
              {recoveryActive ? (
                <div className={groupClassName}>
                  <p className="px-4 py-3 text-sm text-muted">Rikthimi i fjalëkalimit</p>
                  <form action={logoutAction}>
                    <button type="submit" className={`${linkClassName} font-semibold text-accent!`}>
                      <span className="flex items-center gap-3">
                        <IconLogout className="size-5" />
                        Dil
                      </span>
                    </button>
                  </form>
                </div>
              ) : (
                <>
                  <nav aria-label="Menyja" className={groupClassName}>
                    {items.map((item) => (
                      <Link key={item.href} href={item.href} className={linkClassName}>
                        {item.label}
                        {chevron}
                      </Link>
                    ))}
                  </nav>

                  <div className={groupClassName}>
                    {loggedIn ? (
                      <>
                        {cartCount !== null && (
                          <Link href="/shporta" className={linkClassName}>
                            Shporta
                            <span className="flex items-center gap-2">
                              {cartCount > 0 && (
                                <span className="min-w-6 rounded-full bg-accent px-2 py-0.5 text-center text-xs font-bold text-accent-foreground">
                                  {cartCount > 99 ? "99+" : cartCount}
                                </span>
                              )}
                              {chevron}
                            </span>
                          </Link>
                        )}
                        <Link href={accountHref} className={linkClassName}>
                          Llogaria
                          {chevron}
                        </Link>
                        <form action={logoutAction}>
                          <button type="submit" className={`${linkClassName} font-semibold text-accent!`}>
                            <span className="flex items-center gap-3">
                              <IconLogout className="size-5" />
                              Dil
                            </span>
                          </button>
                        </form>
                      </>
                    ) : (
                      <>
                        <Link href="/login" className={linkClassName}>
                          Hyr
                          {chevron}
                        </Link>
                        {/* FIX1 (X2): Author chosen, as on Earnings. */}
                        <Link href="/signup?role=author" className={linkClassName}>
                          Regjistrohu
                          {chevron}
                        </Link>
                      </>
                    )}
                    {installOffer && (
                      <button type="button" onClick={install} className={linkClassName}>
                        Instalo Librum
                      </button>
                    )}
                  </div>

                  {moreGroups.map((group) => (
                    <section key={group.title} aria-label={group.title}>
                      <p className={sectionClassName}>{group.title}</p>
                      <div className={groupClassName}>
                        {group.links.map((link) => (
                          <Link key={link.href} href={link.href} className={linkClassName}>
                            {link.label}
                            {chevron}
                          </Link>
                        ))}
                        {group === moreGroups[0] && supportEmail && (
                          <a href={`mailto:${supportEmail}`} className={linkClassName}>
                            {supportEmail}
                            {chevron}
                          </a>
                        )}
                        {group === moreGroups[0] && instagramHref && (
                          <a href={instagramHref} target="_blank" rel="noopener noreferrer" className={linkClassName}>
                            Instagram
                            <span aria-hidden="true" className="text-muted">
                              ↗
                            </span>
                          </a>
                        )}
                      </div>
                    </section>
                  ))}

                  <p className="flex flex-wrap items-center justify-center gap-x-2 pt-1 text-xs text-muted">
                    <span>&copy; {new Date().getFullYear()} Librum.</span>
                    {partnerHref && (
                      <a href={partnerHref} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        Boto me L&amp;K ↗
                      </a>
                    )}
                  </p>
                </>
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
