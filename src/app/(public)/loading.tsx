import { ViewTransitionBoundary } from "@/components/view-transition-boundary";

// APP FEEL (2026-12-10): an instant skeleton while a page loads, as apps
// show -- a title and a row of book cards in soft paper bars with a
// passing sheen (globals.css, lb-skeleton). It fades out as the real
// page arrives. Screen readers hear "Po ngarkohet…".
export default function Loading() {
  return (
    <ViewTransitionBoundary exit="lb-skeleton-exit" default="none">
      <main className="flex-1" aria-busy="true">
        <p role="status" className="sr-only">
          Po ngarkohet…
        </p>
        <div aria-hidden="true" className="page-container py-10 lg:py-16">
          <div className="lb-skeleton h-3 w-44" />
          <div className="lb-skeleton mt-6 h-11 w-[min(42rem,90%)] sm:h-14" />
          <div className="lb-skeleton mt-3 h-11 w-[min(28rem,65%)] sm:h-14" />
          <div className="mt-10 grid grid-cols-2 gap-x-5 gap-y-8 border-t border-foreground pt-8 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className={i === 2 ? "hidden sm:block" : i > 2 ? "hidden lg:block" : undefined}>
                <div className="lb-skeleton aspect-[5/8] w-full" />
                <div className="lb-skeleton mt-4 h-3 w-1/3" />
                <div className="lb-skeleton mt-2 h-4 w-4/5" />
              </div>
            ))}
          </div>
        </div>
      </main>
    </ViewTransitionBoundary>
  );
}
