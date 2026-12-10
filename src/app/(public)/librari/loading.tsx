import { Bone, BoneBookGrid, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): the bookstore while it loads -- a shelf title,
// the category tabs and rows of book cards.
export default function Loading() {
  return (
    <LoadingScreen className="bg-surface">
      <div className="page-container py-8 sm:py-12">
        <Bone className="h-8 w-[min(22rem,70%)] sm:h-10" />
        <div className="mt-5 flex gap-2.5 overflow-hidden">
          {[7, 5, 6, 8, 5].map((w, i) => (
            <Bone key={i} className="h-11 shrink-0" style={{ width: `${w}rem` }} />
          ))}
        </div>
        <div className="mt-9">
          <BoneBookGrid />
        </div>
        <Bone className="mt-14 h-7 w-[min(18rem,60%)]" />
        <div className="mt-8">
          <BoneBookGrid count={5} />
        </div>
      </div>
    </LoadingScreen>
  );
}
