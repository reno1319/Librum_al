import { Bone, BoneBookGrid, BoneText, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): an author's page while it loads -- picture,
// name and biography, then the author's books.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-5 pb-10 sm:pt-10">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <Bone className="size-24 shrink-0 rounded-full! sm:size-28" />
        <div className="flex flex-1 flex-col gap-3">
          <Bone className="h-10 w-[min(22rem,80%)]" />
          <Bone className="h-4 w-32" />
        </div>
      </div>
      <BoneText lines={3} className="mt-8 max-w-2xl" />
      <div className="mt-12">
        <BoneBookGrid />
      </div>
    </LoadingScreen>
  );
}
