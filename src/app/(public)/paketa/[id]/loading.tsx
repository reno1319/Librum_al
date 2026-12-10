import { Bone, BoneBookGrid, BoneText, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): a series, a bundle or a classic author while
// it loads -- the title, a few lines about it, then its books.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-5 pb-10 sm:pt-10">
      <Bone className="h-3 w-28" />
      <Bone className="mt-5 h-10 w-[min(28rem,85%)] sm:h-12" />
      <BoneText lines={2} className="mt-6 max-w-xl" />
      <div className="mt-12">
        <BoneBookGrid />
      </div>
    </LoadingScreen>
  );
}
