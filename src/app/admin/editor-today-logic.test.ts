import { describe, expect, it } from "vitest";
import { buildEditorToday, describeDrafts, describeNextScheduled, EDITOR_TODO_LIMIT } from "./editor-today-logic";

const NOW = new Date("2026-11-30T12:00:00Z");
const H = 3_600_000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
const post = (id: string, status: string, published_at: string | null, updated_at = at(-H), title = `Post ${id}`) => ({
  id, title, status, published_at, updated_at,
});

describe("buildEditorToday (ED1)", () => {
  it("counts drafts and scheduled posts; live posts count as neither", () => {
    const r = buildEditorToday([
      post("d1", "draft", null),
      post("d2", "draft", at(-40 * 24 * H)),
      post("s1", "published", at(3 * H)),
      post("s2", "published", at(30 * 24 * H)),
      post("l1", "published", at(-H)),
    ], NOW);
    expect(r.draftCount).toBe(2);
    expect(r.scheduledCount).toBe(2);
    expect(r.nextScheduledAt).toBe(at(3 * H));
  });

  it("To do: scheduled within 7 days soonest first, then drafts newest edit first", () => {
    const r = buildEditorToday([
      post("d-old", "draft", null, at(-5 * 24 * H)),
      post("s-later", "published", at(6 * 24 * H)),
      post("d-new", "draft", null, at(-2 * H)),
      post("s-soon", "published", at(2 * H)),
      post("s-far", "published", at(8 * 24 * H)),
    ], NOW);
    expect(r.todo.map((i) => i.key)).toEqual(["scheduled-s-soon", "scheduled-s-later", "draft-d-new", "draft-d-old"]);
    expect(r.todo[0]).toMatchObject({ href: "/admin/blog/s-soon/edit", actionLabel: "Open", title: "“Post s-soon”" });
    expect(r.todo[0].detail).toMatch(/^Goes live .* Tirana time$/);
    expect(r.todo[2]).toMatchObject({ actionLabel: "Continue", detail: "Draft, last edited 2 hours ago" });
  });

  it("caps the list and names an untitled post", () => {
    const many = Array.from({ length: 9 }, (_, i) => post(`d${i}`, "draft", null, at(-i * H - H), i === 0 ? "  " : `P${i}`));
    const r = buildEditorToday(many, NOW);
    expect(r.todo).toHaveLength(EDITOR_TODO_LIMIT);
    expect(r.todo[0].title).toBe("Untitled post");
  });

  it("nothing at all", () => {
    expect(buildEditorToday([], NOW)).toEqual({ draftCount: 0, scheduledCount: 0, nextScheduledAt: null, todo: [] });
  });
});

describe("tile lines", () => {
  it("drafts", () => {
    expect(describeDrafts(0)).toBe("No drafts");
    expect(describeDrafts(1)).toBe("1 post not live yet");
    expect(describeDrafts(4)).toBe("4 posts not live yet");
  });
  it("scheduled", () => {
    expect(describeNextScheduled(0, null)).toBe("Nothing scheduled");
    expect(describeNextScheduled(2, "2026-12-01T16:00:00Z")).toBe("Next: Dec 1, 2026, 17:00");
  });
});
