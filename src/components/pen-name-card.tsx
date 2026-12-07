import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { AvatarField } from "@/components/avatar-field";
import { formControlClasses } from "@/lib/form-styles";
import {
  PEN_NAME_BIO_MAX_LENGTH,
  PEN_NAME_LINK_MAX_LENGTH,
  PEN_NAME_MAX_LENGTH,
  PEN_NAME_MAX_LINKS,
  authorPagePath,
  readPenNameLinks,
  type OwnPenName,
} from "@/lib/pen-names";

// AUTHOR PROFILI (build 1): one author name card -- photo, name, bio,
// links. PUB build 1 moved it here unchanged from Profili, so Admin shows
// the same card for the Librum account's author names (pictures pp1 a).
//   * uploaderId: the SIGNED-IN user, under whose "<uid>/tmp/avatar/..."
//     key the photo is staged (staff's own for a Librum name);
//   * deleteAction: null shows no delete button.
export function PenNameCard({
  penName,
  bookCount: count,
  used,
  photoUrl,
  uploaderId,
  formId,
  updateAction,
  deleteAction,
}: {
  penName: OwnPenName;
  bookCount: number;
  used: boolean;
  photoUrl: string | null;
  uploaderId: string;
  formId?: string;
  updateAction: (formData: FormData) => void | Promise<void>;
  deleteAction: ((formData: FormData) => void | Promise<void>) | null;
}) {
  const isMain = penName.is_default;
  const links = readPenNameLinks(penName.links);
  const Heading = isMain ? "h2" : "h3";

  return (
    <div className="rounded-card border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Heading className="min-w-0 break-words font-serif text-xl font-normal text-primary">{penName.name}</Heading>
        <p className="text-xs text-muted">
          {count} {count === 1 ? "libër" : "libra"}
        </p>
      </div>
      {isMain && <p className="mt-1 text-sm text-muted">Ky emër shfaqet te librat tuaj dhe te faqja juaj e autorit.</p>}
      {used && (
        <Link
          href={authorPagePath(penName.id)}
          className="focus-ring mt-1 inline-block rounded-sm text-sm font-medium text-primary underline underline-offset-2 hover:decoration-2"
        >
          Shikoni faqen e autorit &rarr;
        </Link>
      )}

      <form
        id={formId}
        action={updateAction}
        className="mt-4 flex flex-col gap-4"
      >
        <AvatarField userId={uploaderId} existingAvatarUrl={photoUrl} />
        {photoUrl && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="removePhoto" className="focus-ring size-4" />
            Hiqeni foton
          </label>
        )}

        <label className="flex flex-col gap-1 text-sm">
          {isMain ? "Emri juaj i autorit" : "Emri"}
          <input
            name="name"
            type="text"
            required
            maxLength={PEN_NAME_MAX_LENGTH}
            defaultValue={penName.name}
            className={formControlClasses}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          Biografia (opsionale)
          <textarea
            name="bio"
            rows={4}
            maxLength={PEN_NAME_BIO_MAX_LENGTH}
            defaultValue={penName.bio ?? ""}
            placeholder={
              isMain
                ? "Disa fjali për ju, që lexuesit i shohin në faqen tuaj të autorit."
                : "Disa fjali që lexuesit i shohin në faqen e autorit të këtij pseudonimi."
            }
            className={formControlClasses}
          />
        </label>

        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1">Lidhjet (opsionale, deri në {PEN_NAME_MAX_LINKS})</legend>
          {Array.from({ length: PEN_NAME_MAX_LINKS }, (_, i) => (
            <input
              key={i}
              name="links"
              type="url"
              inputMode="url"
              maxLength={PEN_NAME_LINK_MAX_LENGTH}
              pattern="https://.*"
              placeholder="https://"
              aria-label={`Lidhja ${i + 1}`}
              defaultValue={links[i] ?? ""}
              className={formControlClasses}
            />
          ))}
          <span className="text-muted">Adresa të plota interneti që fillojnë me https://.</span>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={buttonClasses("primary", "md")}>
            Ruani
          </button>
        </div>
      </form>

      {!isMain && !used && deleteAction && (
        <form action={deleteAction} className="mt-3">
          <button
            type="submit"
            className="focus-ring rounded-control border border-border px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
          >
            Fshini pseudonimin
          </button>
        </form>
      )}
    </div>
  );
}
