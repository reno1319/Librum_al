import { Bone, BoneText, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): an article while it loads -- category, title,
// byline, the picture and the first paragraphs, in the reading column.
export default function Loading() {
  return (
    <LoadingScreen className="mx-auto w-full max-w-2xl px-4 pt-5 pb-12 sm:px-6 sm:pt-10">
      <Bone className="h-3 w-28" />
      <Bone className="mt-5 h-10 w-full sm:h-12" />
      <Bone className="mt-3 h-10 w-3/4 sm:h-12" />
      <div className="mt-6 flex items-center gap-3">
        <Bone className="size-9 rounded-full!" />
        <Bone className="h-3.5 w-40" />
      </div>
      <Bone className="mt-8 aspect-[3/2] w-full" />
      <BoneText lines={5} className="mt-8" />
      <BoneText lines={4} className="mt-8" />
    </LoadingScreen>
  );
}
