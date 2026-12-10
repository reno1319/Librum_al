import { Bone, BonePageHeader, BoneRow, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): the cart and checkout while they load -- the
// header, the lines of the cart and the total.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-5 pb-10 sm:pt-10">
      <BonePageHeader />
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          {Array.from({ length: 3 }, (_, i) => (
            <BoneRow key={i} />
          ))}
        </div>
        <div className="flex flex-col gap-4 rounded-card border border-border bg-surface p-5 lg:self-start">
          <Bone className="h-4 w-24" />
          <Bone className="h-8 w-32" />
          <Bone className="h-12 w-full" />
        </div>
      </div>
    </LoadingScreen>
  );
}
