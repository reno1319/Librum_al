import { Bone, BonePageBand, BoneText, LoadingScreen } from "@/components/skeletons";
import { CoverFlightLoading } from "@/components/cover-flight";

// SKELETONS (2026-12-10): the public site's default loading screen -- a
// title band and the opening paragraphs -- for every page without a
// skeleton of its own (home, About, Help, Terms, sign-in...). Sections
// with their own shape (the bookstore, a book, the blog, the dashboard,
// the account...) have their own loading.tsx next to their page.
// COVER FLIGHT: while a tapped cover is flying to its book, this shows the
// book page's skeleton instead (that page's own may not be known yet).
export default function Loading() {
  return (
    <CoverFlightLoading>
      <LoadingScreen>
        <BonePageBand />
        <div className="page-container grid gap-12 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:py-16">
          <div className="flex flex-col gap-10">
            <BoneText lines={4} />
            <BoneText lines={3} />
          </div>
          <Bone className="hidden aspect-[4/3] w-full lg:block" />
        </div>
      </LoadingScreen>
    </CoverFlightLoading>
  );
}
