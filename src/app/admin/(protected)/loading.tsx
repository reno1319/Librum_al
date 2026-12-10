import { BonePageHeader, BoneStatTiles, BoneTable, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): any admin page while it loads, beside the
// admin menu (which stays) -- the header, the numbers and a table.
export default function Loading() {
  return (
    <LoadingScreen className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 md:px-10 md:py-9">
      <BonePageHeader />
      <BoneStatTiles />
      <BoneTable />
    </LoadingScreen>
  );
}
