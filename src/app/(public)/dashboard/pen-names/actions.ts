"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { librumBookActor, LIBRUM_HOME, type BookActor, type BookActorMode } from "@/lib/book-actor";
import { groupAllDigits } from "@/lib/catalog-price";
import { detectCoverImageKind, resolveVerifiedCoverStorageDetails } from "@/lib/cover-image";
import { IMAGE_CACHE_CONTROL_SECONDS, PEN_NAME_PHOTO_SIZE, shrinkImageToJpeg } from "@/lib/cover-resize";
import { AVATARS_BUCKET } from "@/lib/avatar-path";
import { createPenNameWriteClient, resolveOwnPenNameId } from "@/lib/pen-name-write-client";
import { canonicalPenNamePhotoPath, isPenNamePhotoPath } from "@/lib/pen-name-photo-path";
import { ACCOUNT_NAME_MAX_LENGTH, ACCOUNT_NAME_TOO_LONG_MESSAGE } from "@/lib/account-name";
import { checkStagedUploadSize } from "@/lib/staged-upload-size";
import {
  PEN_NAME_BIO_MAX_LENGTH,
  PEN_NAME_PHOTO_MAX_BYTES,
  PEN_NAME_TAKEN_MESSAGE,
  authorPagePath,
  parsePenNameLinks,
  parsePenNameName,
  penNameErrorMessage,
} from "@/lib/pen-names";

// PEN-NAMES-1 (migration 20261019184512): Dashboard > Pen names.
//
//   * name, bio and links: the author's SESSION client, which may update
//     exactly those three columns of its own rows (column grant + RLS);
//   * the photo: validated here, then uploaded and its path written with
//     the server-only pen name writer, under a fresh random folder
//     (src/lib/pen-name-photo-path.ts) so its address never names the
//     account (9a);
//   * delete: only an unused (no book, series or bundle), non-default pen
//     name, through the same writer, filtered by id AND author;
//   * create (AUTHOR PROFILI build 1, "+ Shto pseudonim"): the same
//     resolveOwnPenNameId path the per-book pen name box uses.
//
// AUTHOR PROFILI (build 1): these forms live on Dashboard > Profili now;
// /dashboard/pen-names only redirects there.

const PAGE = "/dashboard/profile";
const SAVE_ERROR = "Pseudonimi nuk u ruajt dot. Provoni përsëri.";
const PHOTO_ERROR = "Fotoja nuk u ruajt dot. Provoni përsëri.";
const PROFILE_SAVE_ERROR = "Profili nuk u ruajt dot. Provoni përsëri.";
const CREATE_ERROR = "Pseudonimi nuk u shtua dot. Provoni përsëri.";
const DELETE_ERROR = "Pseudonimi nuk u fshi dot. Provoni përsëri.";
const IN_USE_MESSAGE = "Ky pseudonim përdoret ende nga një libër, seri ose paketë, ndaj nuk mund të fshihet.";
// Same private staging area and key shape AvatarField uses.
const STAGING_BUCKET = "manuscripts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function failAt(page: string, message: string): never {
  redirect(`${page}?error=${encodeURIComponent(message)}`);
}

function fail(message: string): never {
  failAt(PAGE, message);
}

// PUB build 1 (lp1 a): the Librum account's author names are edited by
// staff in Admin with this same code. Its own default name ("Librum")
// is not one of them and is never edited here.
function librumAuthorNamePage(penNameId: string): string {
  return `${LIBRUM_HOME}/authors/${penNameId}`;
}

type OwnPenNameRow = { id: string; is_default: boolean; avatar_path: string | null };

async function requireOwnPenName(penNameId: string, mode: BookActorMode = "author") {
  if (mode === "librum") {
    const actor = await librumBookActor();
    const page = UUID_PATTERN.test(penNameId) ? librumAuthorNamePage(penNameId) : LIBRUM_HOME;
    if (!UUID_PATTERN.test(penNameId)) failAt(page, SAVE_ERROR);
    const { data: row, error } = await actor.db
      .from("pen_names")
      .select("id, is_default, avatar_path")
      .eq("id", penNameId)
      .eq("author_id", actor.authorId)
      .maybeSingle<OwnPenNameRow>();
    if (error || !row || row.is_default) failAt(LIBRUM_HOME, SAVE_ERROR);
    // The staff member's own session reads and removes their staged photo;
    // the name, bio and links are written by the service client, bound to
    // the Librum account.
    return {
      supabase: actor.session,
      textWriter: actor.db,
      user: { id: actor.authorId },
      stagingUserId: actor.sessionUserId,
      row,
      page,
      actor: actor as BookActor | null,
    };
  }
  if (!UUID_PATTERN.test(penNameId)) fail(SAVE_ERROR);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${PAGE}`);

  const { data: row, error } = await supabase
    .from("pen_names")
    .select("id, is_default, avatar_path")
    .eq("id", penNameId)
    .eq("author_id", user.id)
    .maybeSingle<OwnPenNameRow>();
  if (error || !row) fail(SAVE_ERROR);
  return { supabase, textWriter: supabase, user, stagingUserId: user.id, row, page: PAGE, actor: null as BookActor | null };
}

// The staged photo (AvatarField: "<uid>/tmp/avatar/<uuid>.<ext>" in the
// private staging bucket), re-validated here: size and real byte
// signature, never the client's word.
async function readStagedPhoto(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  tempPath: string,
  page: string = PAGE,
) {
  const failHere: (message: string) => never = (message) => failAt(page, message);
  if (!tempPath.startsWith(`${userId}/tmp/avatar/`) || !/\.(jpe?g|png)$/i.test(tempPath) || tempPath.includes("..")) {
    failHere("Kjo foto nuk është më e vlefshme. Zgjidheni skedarin përsëri.");
  }
  // G2 c2: refuse an oversized file before reading it.
  if ((await checkStagedUploadSize(supabase.storage.from(STAGING_BUCKET), tempPath, PEN_NAME_PHOTO_MAX_BYTES)) === "too_large") {
    failHere("Ky imazh e kalon kufirin prej 5 MB.");
  }
  const { data, error } = await supabase.storage.from(STAGING_BUCKET).download(tempPath);
  if (error || !data) {
    console.error("pen names: staged photo download failed:", error);
    failHere("Fotoja e ngarkuar ka skaduar ose nuk u lexua dot. Zgjidheni përsëri.");
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length > PEN_NAME_PHOTO_MAX_BYTES) failHere("Ky imazh e kalon kufirin prej 5 MB.");
  const kind = await detectCoverImageKind(
    new File([new Uint8Array(bytes)], "pen-name", { type: "application/octet-stream" }),
  );
  if (!kind) failHere("Ky nuk duket si imazh i vlefshëm JPEG ose PNG.");
  // COVERS-1: the stored photo is always the shrunk JPEG.
  const shrunk = await shrinkImageToJpeg(bytes, PEN_NAME_PHOTO_SIZE);
  if (!shrunk) failHere("Fotoja e ngarkuar nuk u lexua dot. Provoni përsëri.");
  const { extension, contentType } = resolveVerifiedCoverStorageDetails("jpeg");
  return { bytes: shrunk, extension, contentType };
}

export async function updatePenName(penNameId: string, formData: FormData) {
  return updatePenNameAs("author", penNameId, formData);
}

export async function updateLibrumAuthorName(penNameId: string, formData: FormData) {
  return updatePenNameAs("librum", penNameId, formData);
}

async function updatePenNameAs(mode: BookActorMode, penNameId: string, formData: FormData) {
  const { supabase, textWriter, user, stagingUserId, row, page, actor } = await requireOwnPenName(penNameId, mode);
  const failHere: (message: string) => never = (message) => failAt(page, message);

  const name = parsePenNameName(formData.get("name"));
  if (!name.ok) failHere(name.message);
  const bio = String(formData.get("bio") ?? "").trim();
  if (bio.length > PEN_NAME_BIO_MAX_LENGTH) {
    failHere(`Biografia mund të ketë deri në ${groupAllDigits(PEN_NAME_BIO_MAX_LENGTH)} karaktere.`);
  }
  const links = parsePenNameLinks(formData.getAll("links"));
  if (!links.ok) failHere(links.message);

  // AUTHOR PROFILI (build 1, Renato's Q1 b): on Profili the main card's
  // one Ruani also saves the account name, which sits above the card.
  // Only the default pen name's form carries it. It is checked with
  // everything else before any write, and written first, on the session
  // client, to exactly the caller's own row (display_name only: the
  // author name is this pen name's own name, synced to the profile by
  // the database).
  let displayName: string | null = null;
  if (row.is_default && formData.has("displayName")) {
    displayName = String(formData.get("displayName") ?? "").trim();
    if (!displayName) failHere("Emri nuk mund të jetë bosh");
    if (displayName.length > ACCOUNT_NAME_MAX_LENGTH) failHere(ACCOUNT_NAME_TOO_LONG_MESSAGE);
  }

  const tempPhotoPath = String(formData.get("avatarStoragePath") ?? "").trim();
  const removePhoto = formData.get("removePhoto") === "on";
  const photo = tempPhotoPath ? await readStagedPhoto(supabase, stagingUserId, tempPhotoPath, page) : null;

  if (displayName !== null) {
    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .update({ display_name: displayName })
      .eq("id", user.id)
      .select("id");
    if (
      profileError ||
      !Array.isArray(profileRows) ||
      profileRows.length !== 1 ||
      (profileRows[0] as { id?: unknown }).id !== user.id
    ) {
      console.error("updatePenName: account name update failed", {
        code: (profileError as { code?: string } | null)?.code ?? null,
      });
      failHere(PROFILE_SAVE_ERROR);
    }
  }

  const { data: written, error: updateError } = await textWriter
    .from("pen_names")
    .update({ name: name.name, bio: bio === "" ? null : bio, links: links.links })
    .eq("id", row.id)
    .eq("author_id", user.id)
    .select("id");
  if (updateError) {
    // 23505: the (author, lower(name)) unique index -- another of this
    // author's pen names already has the name.
    if ((updateError as { code?: string }).code === "23505") failHere(PEN_NAME_TAKEN_MESSAGE);
    console.error("updatePenName: update failed", { code: (updateError as { code?: string }).code ?? null });
    failHere(penNameErrorMessage(updateError) ?? SAVE_ERROR);
  }
  if (!Array.isArray(written) || written.length !== 1) failHere(SAVE_ERROR);

  const oldPhotoPath = row.avatar_path;
  let newPhotoPath: string | null | undefined;
  const writer = createPenNameWriteClient();
  if (photo) {
    newPhotoPath = canonicalPenNamePhotoPath(randomUUID(), photo.extension);
    const { error: uploadError } = await writer.storage
      .from(AVATARS_BUCKET)
      .upload(newPhotoPath, photo.bytes, {
        contentType: photo.contentType,
        cacheControl: IMAGE_CACHE_CONTROL_SECONDS,
        upsert: false,
      });
    if (uploadError) {
      console.error("updatePenName: photo upload failed:", uploadError);
      failHere(PHOTO_ERROR);
    }
  } else if (removePhoto && oldPhotoPath !== null) {
    newPhotoPath = null;
  }

  if (newPhotoPath !== undefined) {
    const { data: photoRows, error: photoWriteError } = await writer
      .from("pen_names")
      .update({ avatar_path: newPhotoPath })
      .eq("id", row.id)
      .eq("author_id", user.id)
      .select("id, avatar_path");
    if (
      photoWriteError ||
      !Array.isArray(photoRows) ||
      photoRows.length !== 1 ||
      (photoRows[0] as { avatar_path: unknown }).avatar_path !== newPhotoPath
    ) {
      console.error("updatePenName: photo path write failed:", photoWriteError);
      if (newPhotoPath) {
        await writer.storage.from(AVATARS_BUCKET).remove([newPhotoPath]);
      }
      failHere(PHOTO_ERROR);
    }
    // The superseded photo, only when it has exactly the canonical shape
    // (it came from this author's own row).
    if (oldPhotoPath !== null && isPenNamePhotoPath(oldPhotoPath) && oldPhotoPath !== newPhotoPath) {
      const { error: removeError } = await writer.storage.from(AVATARS_BUCKET).remove([oldPhotoPath]);
      if (removeError) console.error("updatePenName: old photo cleanup failed:", removeError);
    }
  }

  if (tempPhotoPath) {
    const { error: cleanupError } = await supabase.storage.from(STAGING_BUCKET).remove([tempPhotoPath]);
    if (cleanupError) console.error("updatePenName: staged photo cleanup failed:", cleanupError);
  }

  if (displayName !== null) revalidatePath("/", "layout");
  revalidatePath(page);
  revalidatePath(authorPagePath(row.id));
  if (actor) {
    await actor.record("librum.author_name_saved", row.id, { name: name.name });
    redirect(`${page}?success=${encodeURIComponent("Emri i autorit u ruajt.")}`);
  }
  redirect(`${PAGE}?success=${encodeURIComponent(row.is_default ? "Profili u ruajt." : "Pseudonimi u ruajt.")}`);
}

export async function deletePenName(penNameId: string) {
  const { supabase, user, row } = await requireOwnPenName(penNameId);
  if (row.is_default) fail("Pseudonimi kryesor nuk mund të fshihet. Është emri juaj publik i autorit.");

  // "Unused" = no book (any status), series or bundle. The foreign keys
  // refuse deleting a used pen name anyway; this gives the clear message.
  const [books, series, bundles] = await Promise.all([
    supabase.from("books").select("id", { count: "exact", head: true }).eq("author_id", user.id).eq("pen_name_id", row.id),
    supabase.from("series").select("id", { count: "exact", head: true }).eq("author_id", user.id).eq("pen_name_id", row.id),
    supabase.from("bundles").select("id", { count: "exact", head: true }).eq("author_id", user.id).eq("pen_name_id", row.id),
  ]);
  if (books.error || series.error || bundles.error) fail(DELETE_ERROR);
  if ((books.count ?? 0) + (series.count ?? 0) + (bundles.count ?? 0) > 0) fail(IN_USE_MESSAGE);

  const writer = createPenNameWriteClient();
  const { data: deleted, error: deleteError } = await writer
    .from("pen_names")
    .delete()
    .eq("id", row.id)
    .eq("author_id", user.id)
    .eq("is_default", false)
    .select("id");
  if (deleteError) {
    console.error("deletePenName: delete failed", { code: (deleteError as { code?: string }).code ?? null });
    fail((deleteError as { code?: string }).code === "23503" ? IN_USE_MESSAGE : DELETE_ERROR);
  }
  if (!Array.isArray(deleted) || deleted.length !== 1) fail(DELETE_ERROR);

  if (row.avatar_path !== null && isPenNamePhotoPath(row.avatar_path)) {
    const { error: removeError } = await writer.storage.from(AVATARS_BUCKET).remove([row.avatar_path]);
    if (removeError) console.error("deletePenName: photo cleanup failed:", removeError);
  }

  revalidatePath(PAGE);
  redirect(`${PAGE}?success=${encodeURIComponent("Pseudonimi u fshi.")}`);
}

// AUTHOR PROFILI (build 1): "+ Shto pseudonim". The name follows the
// per-book box's rules (parsePenNameName); the session author is the only
// author passed. resolve_author_pen_name returns an existing pen name for
// a name the author already uses (any case), so a returned id that was
// already one of theirs means "taken", never a second pen name.
export async function createPenName(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${PAGE}`);
  return createPenNameFor(supabase, user.id, PAGE, null, formData);
}

// PUB build 1: "Add name" on Admin > Librum's books -- a new author name
// of the Librum account, the same rules as an author's own.
export async function createLibrumAuthorName(formData: FormData) {
  const actor = await librumBookActor();
  return createPenNameFor(actor.db, actor.authorId, LIBRUM_HOME, actor, formData);
}

async function createPenNameFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  authorId: string,
  page: string,
  actor: BookActor | null,
  formData: FormData,
) {
  const user = { id: authorId };
  const failHere: (message: string) => never = (message) => failAt(page, message);
  const name = parsePenNameName(formData.get("name"));
  if (!name.ok) failHere(name.message);

  const [{ data: profile }, { data: existing, error: existingError }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).single<{ role: string }>(),
    supabase.from("pen_names").select("id").eq("author_id", user.id).returns<{ id: string }[]>(),
  ]);
  if (profile?.role !== "author" || existingError || !Array.isArray(existing)) failHere(CREATE_ERROR);

  const result = await resolveOwnPenNameId(user.id, name.name);
  if (!result.ok) failHere(result.reason === "invalid" ? result.message : CREATE_ERROR);
  if (existing.some((row) => row.id === result.penNameId)) failHere(PEN_NAME_TAKEN_MESSAGE);

  revalidatePath(page);
  if (actor) {
    await actor.record("librum.author_name_added", result.penNameId, { name: name.name });
    redirect(`${page}?success=${encodeURIComponent("Emri i autorit u shtua.")}`);
  }
  redirect(`${PAGE}?success=${encodeURIComponent("Pseudonimi u shtua.")}`);
}
