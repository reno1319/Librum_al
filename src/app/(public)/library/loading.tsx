import { BoneBookGrid, BonePageHeader, LoadingScreen } from "@/components/skeletons";

// SKELETONS (2026-12-10): a reader's library, wishlist or followed
// authors while they load -- the header and a grid of books.
export default function Loading() {
  return (
    <LoadingScreen className="page-container pt-5 pb-10 sm:pt-10">
      <BonePageHeader />
      <div className="mt-10">
        <BoneBookGrid />
      </div>
    </LoadingScreen>
  );
}
