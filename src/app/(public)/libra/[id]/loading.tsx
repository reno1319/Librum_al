import { Bone, BoneBook, BoneText, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): a book page while it loads -- the cover beside
// the title, byline, price and buttons, then the description.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-4 pb-16 sm:pt-5">
      <div className="grid gap-8 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] md:gap-12 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,17rem)]">
        <Bone className="mx-auto aspect-[5/8] w-[min(15rem,62%)] md:w-full" />
        <div className="flex flex-col gap-4">
          <Bone className="h-3 w-24" />
          <Bone className="h-10 w-[90%] sm:h-12" />
          <Bone className="h-4 w-40" />
          <Bone className="h-4 w-32" />
          <BoneText lines={5} className="mt-6" />
        </div>
        <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 lg:self-start">
          <Bone className="h-8 w-28" />
          <Bone className="h-11 w-full" />
          <Bone className="h-11 w-full" />
        </div>
      </div>
      <Bone className="mt-14 h-7 w-56" />
      <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <BoneBook key={i} className={i >= 2 && i < 4 ? "hidden sm:block" : i >= 4 ? "hidden lg:block" : undefined} />
        ))}
      </div>
    </LoadingScreen>
  );
}
