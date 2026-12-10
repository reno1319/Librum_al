import type { CSSProperties, ReactNode } from "react";
import { ViewTransitionBoundary } from "@/components/view-transition-boundary";

// SKELETONS (2026-12-10): the building blocks of every loading.tsx --
// soft paper bars with a passing sheen (globals.css, lb-skeleton) laid
// out like the page that is coming, so the screen never goes blank while
// it loads. Server components; no data.

/** One placeholder bar or box; size and shape come from the classes. */
export function Bone({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div className={`lb-skeleton ${className}`} style={style} />;
}

/** Lines of text, the last one shorter, like a paragraph. */
export function BoneText({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  return (
    <div className={`flex flex-col gap-2.5 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <Bone key={i} className={`h-3.5 ${i === lines - 1 ? "w-3/5" : "w-full"}`} />
      ))}
    </div>
  );
}

/** A book card: the 5:8 cover, then its genre, title and author. */
export function BoneBook({ className = "" }: { className?: string }) {
  return (
    <div className={className}>
      <Bone className="aspect-[5/8] w-full" />
      <Bone className="mt-4 h-2.5 w-1/3" />
      <Bone className="mt-2.5 h-4 w-4/5" />
      <Bone className="mt-2 h-3 w-1/2" />
    </div>
  );
}

/** A grid of book cards: two on phones, three from 640px, five from 1024px. */
export function BoneBookGrid({ count = 10 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-5">
      {Array.from({ length: count }, (_, i) => (
        <BoneBook key={i} className={i >= 4 && i < 6 ? "hidden sm:block" : i >= 6 ? "hidden lg:block" : undefined} />
      ))}
    </div>
  );
}

/** A row of a list: a small cover or picture, two lines, an action. */
export function BoneRow({ cover = true }: { cover?: boolean }) {
  return (
    <div className="flex items-center gap-4 border-b border-border py-4">
      {cover ? <Bone className="aspect-[5/8] w-12 shrink-0" /> : <Bone className="size-10 shrink-0 rounded-full!" />}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <Bone className="h-4 w-2/3" />
        <Bone className="h-3 w-1/3" />
      </div>
      <Bone className="h-9 w-20 shrink-0" />
    </div>
  );
}

/** The paper title band of the inner pages: label, title, lead. */
export function BonePageBand() {
  return (
    <div className="border-b border-foreground">
      <div className="page-container py-10 lg:py-16">
        <Bone className="h-3 w-40" />
        <Bone className="mt-6 h-11 w-[min(40rem,85%)] sm:h-16" />
        <Bone className="mt-5 h-4 w-[min(30rem,70%)]" />
      </div>
    </div>
  );
}

/** A dashboard or account page header: label, title, ink rule. */
export function BonePageHeader() {
  return (
    <div className="border-b border-foreground pb-6">
      <Bone className="h-3 w-28" />
      <Bone className="mt-4 h-9 w-[min(26rem,75%)] md:h-12" />
    </div>
  );
}

/** Numbers in tiles, as on the dashboard and the admin home. */
export function BoneStatTiles({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-card border border-border bg-surface p-5">
          <Bone className="h-3 w-24" />
          <Bone className="mt-4 h-8 w-20" />
        </div>
      ))}
    </div>
  );
}

/** A table: a header line and rows. */
export function BoneTable({ rows = 6 }: { rows?: number }) {
  return (
    <div className="rounded-card border border-border bg-surface">
      <div className="flex gap-6 border-b border-border px-5 py-3.5">
        <Bone className="h-3 w-1/4" />
        <Bone className="h-3 w-1/6" />
        <Bone className="h-3 w-1/6" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-border px-5 py-4 last:border-b-0">
          <Bone className="h-4 w-1/3" />
          <Bone className="h-3.5 w-1/6" />
          <Bone className="h-3.5 w-1/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * The frame of every loading screen: one <main> that says it is busy,
 * "Po ngarkohet…" for screen readers, the picture hidden from them, and a
 * quick fade as the real page takes its place.
 */
export function LoadingScreen({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <ViewTransitionBoundary exit="lb-skeleton-exit" default="none">
      <main className={`flex-1 ${className}`} aria-busy="true">
        <p role="status" className="sr-only">
          Po ngarkohet…
        </p>
        <div aria-hidden="true">{children}</div>
      </main>
    </ViewTransitionBoundary>
  );
}
