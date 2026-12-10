import { BookPageLoading } from "@/components/cover-flight";

// SKELETONS (2026-12-10): a book page while it loads, on the page's own
// grid. COVER FLIGHT: its cover slot shows the cover the reader just
// tapped (cover-flight.tsx), so it lands there and stays until the page
// arrives.
export default function Loading() {
  return <BookPageLoading />;
}
