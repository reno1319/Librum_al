import { BonePageHeader, BoneRow, BoneStatTiles, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): any dashboard page while it loads, under the
// dashboard's menu (which stays) -- the page header, the numbers and a
// list of books.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-6 pb-16">
      <BonePageHeader />
      <div className="mt-8">
        <BoneStatTiles />
      </div>
      <div className="mt-8">
        {Array.from({ length: 4 }, (_, i) => (
          <BoneRow key={i} />
        ))}
      </div>
    </LoadingScreen>
  );
}
