import { Bone, BonePageBand, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): the blog, its categories and its search while
// they load -- the title band, the category tabs and article cards.
export default function Loading() {
  return (
    <LoadingScreen>
      <BonePageBand />
      <div className="page-container py-10">
        <div className="flex gap-2.5 overflow-hidden">
          {[6, 8, 5, 7].map((w, i) => (
            <Bone key={i} className="h-9 shrink-0" style={{ width: `${w}rem` }} />
          ))}
        </div>
        <div className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={i >= 2 ? "hidden sm:block" : undefined}>
              <Bone className="aspect-[3/2] w-full" />
              <Bone className="mt-5 h-3 w-24" />
              <Bone className="mt-3 h-6 w-[85%]" />
              <Bone className="mt-3 h-3.5 w-full" />
              <Bone className="mt-2 h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      </div>
    </LoadingScreen>
  );
}
