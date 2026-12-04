// One item of a ShelfSlider row: a phone shows about two and a half,
// then 3, 4 and 5 across per page. In a file without "use client" so the
// server page (/librari) gets the string, not a client reference (see
// src/app/client-boundary.guard.test.ts).
export const SHELF_ITEM_CLASSES =
  "flex w-[42%] shrink-0 snap-start sm:w-[calc((100%-3rem)/3)] md:w-[calc((100%-4.5rem)/4)] lg:w-[calc((100%-6rem)/5)]";
