import { Bone, BonePageHeader, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): the account pages while they load -- the
// header, then grouped settings cards.
export default function Loading() {
  return (
    <LoadingScreen className="mx-auto w-full max-w-2xl px-4 pt-5 pb-10 sm:px-6 sm:pt-10">
      <BonePageHeader />
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="mt-8 rounded-card border border-border bg-surface p-5">
          <Bone className="h-5 w-40" />
          <Bone className="mt-5 h-11 w-full" />
          <Bone className="mt-3 h-11 w-full" />
        </div>
      ))}
    </LoadingScreen>
  );
}
