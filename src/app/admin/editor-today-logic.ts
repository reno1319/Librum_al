import { blogPublishState, formatTiranaDateTime } from "@/lib/blog-schedule";
import { formatRelativeTime, type TodoItem } from "./admin-landing-logic";

// ED1 (Renato 2026-11-30): the Editor role's admin Today page. An Editor
// holds only blog permissions, so the queues on Today (reviews, reports,
// refunds) are never theirs; this is the blog's own version: two tiles
// (drafts, scheduled) and a To do list of scheduled posts going live
// soon, then the drafts last worked on. Owner, Admin and Moderator keep
// their Today page unchanged.

export type EditorTodayPost = {
  id: string;
  title: string;
  status: string;
  published_at: string | null;
  updated_at: string;
};

export const EDITOR_SOON_DAYS = 7;
export const EDITOR_TODO_LIMIT = 5;

export type EditorToday = {
  draftCount: number;
  scheduledCount: number;
  nextScheduledAt: string | null;
  todo: TodoItem[];
};

function postTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed ? `“${trimmed}”` : "Untitled post";
}

export function buildEditorToday(
  posts: readonly EditorTodayPost[],
  now: Date = new Date(),
  limit: number = EDITOR_TODO_LIMIT,
): EditorToday {
  const drafts = posts
    .filter((p) => blogPublishState(p, now) === "draft")
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const scheduled = posts
    .filter((p) => blogPublishState(p, now) === "scheduled" && p.published_at !== null)
    .sort((a, b) => Date.parse(a.published_at as string) - Date.parse(b.published_at as string));

  const soonUntil = now.getTime() + EDITOR_SOON_DAYS * 86_400_000;
  const soon = scheduled.filter((p) => Date.parse(p.published_at as string) <= soonUntil);

  const todo: TodoItem[] = [
    ...soon.map((p) => ({
      key: `scheduled-${p.id}`,
      href: `/admin/blog/${p.id}/edit`,
      title: postTitle(p.title),
      detail: `Goes live ${formatTiranaDateTime(p.published_at as string)} Tirana time`,
      actionLabel: "Open",
      at: p.published_at as string,
    })),
    ...drafts.map((p) => ({
      key: `draft-${p.id}`,
      href: `/admin/blog/${p.id}/edit`,
      title: postTitle(p.title),
      detail: `Draft, last edited ${formatRelativeTime(p.updated_at, now)}`,
      actionLabel: "Continue",
      at: p.updated_at,
    })),
  ].slice(0, limit);

  return {
    draftCount: drafts.length,
    scheduledCount: scheduled.length,
    nextScheduledAt: scheduled[0]?.published_at ?? null,
    todo,
  };
}

/** The small line under the Scheduled tile. */
export function describeNextScheduled(count: number, nextAt: string | null): string {
  if (count === 0 || !nextAt) return "Nothing scheduled";
  return `Next: ${formatTiranaDateTime(nextAt)}`;
}

/** The small line under the Drafts tile. */
export function describeDrafts(count: number): string {
  if (count === 0) return "No drafts";
  return count === 1 ? "1 post not live yet" : `${count} posts not live yet`;
}
