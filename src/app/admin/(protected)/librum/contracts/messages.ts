// PUB build 2: the messages Admin > Librum's books shows after an author
// change (listed in src/lib/page-messages.ts, which only shows known
// messages).
export const LIBRUM_AUTHOR_ADDED = "The author is added.";
export const LIBRUM_AUTHOR_SAVED = "The author’s name and email are saved.";
export const LIBRUM_AUTHOR_SHARE_SAVED = "The new share is saved. It applies to sales from now on.";
export const LIBRUM_AUTHOR_NAME_LINKED = "The author name now belongs to this author.";
export const LIBRUM_AUTHOR_NAME_UNLINKED = "The author name was taken off this author.";
export const LIBRUM_AUTHOR_REMOVED = "The author was removed.";
export const LIBRUM_AUTHOR_LINK_SENT = "The sales link was emailed. It works for 30 days, and older links stop working.";
export const LIBRUM_AUTHOR_LINK_NOT_SENT =
  "The email couldn’t be sent, so no new link was made. Older links still work. Please try again.";
export const LIBRUM_AUTHOR_BAD_NAME = "Type the author’s name (up to 120 characters).";
export const LIBRUM_AUTHOR_BAD_EMAIL = "Type a valid email address.";
export const LIBRUM_AUTHOR_BAD_SHARE = "Type the share as a percent from 0 to 100, for example 40 or 37,5.";
export const LIBRUM_AUTHOR_EMAIL_TAKEN = "Another author already has this email. Nothing was changed.";
export const LIBRUM_AUTHOR_OWNER_ONLY = "Only an Owner can set or change a share. Nothing was changed.";
export const LIBRUM_AUTHOR_NAME_TAKEN = "This author name already belongs to another author. Nothing was changed.";
export const LIBRUM_AUTHOR_STILL_HAS_NAMES =
  "Take this author’s names off first. An author with names can’t be removed. Nothing was changed.";
export const LIBRUM_AUTHOR_HAS_SALES =
  "This author has sales, so they can’t be removed. Their sales history is kept. Nothing was changed.";
export const LIBRUM_AUTHOR_FAILED = "Couldn’t save. Nothing was changed. Please try again.";
