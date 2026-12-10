import { describe, expect, it, vi } from "vitest";
import {
  directionOfClick,
  directionOfPop,
  watchNavDirection,
  type NavDirectionDocument,
  type NavDirectionWindow,
  type NavTarget,
} from "./nav-direction";

// A fake element: `matches` lists the selectors its closest() finds, and
// the attribute the found control carries.
function target(matches: string[], navDir: string | null = null): NavTarget {
  return {
    closest: (selector) =>
      matches.includes(selector) ? { getAttribute: (name) => (name === "data-nav-dir" ? navDir : null) } : null,
  };
}

describe("directionOfClick", () => {
  it("a link pushes forward", () => {
    expect(directionOfClick(target(["a[href], button"]))).toBe("forward");
  });

  it("a tab bar link switches tabs", () => {
    expect(directionOfClick(target(["a[href], button", "[data-mobile-tabbar]"]))).toBe("tab");
  });

  it("a link's own data-nav-dir wins (the back chevron, a tap back to a tab's first screen)", () => {
    expect(directionOfClick(target(["a[href], button"], "back"))).toBe("back");
    expect(directionOfClick(target(["a[href], button", "[data-mobile-tabbar]"], "back"))).toBe("back");
  });

  it("an unknown data-nav-dir is ignored", () => {
    expect(directionOfClick(target(["a[href], button"], "sideways"))).toBe("forward");
  });

  it("a click on nothing that navigates leaves the direction alone", () => {
    expect(directionOfClick(target([]))).toBeNull();
    expect(directionOfClick(null)).toBeNull();
  });
});

describe("directionOfPop", () => {
  it("the back button pops", () => {
    expect(directionOfPop({})).toBe("back");
  });

  it("a swipe the browser already animated does not slide again", () => {
    expect(directionOfPop({ hasUAVisualTransition: true })).toBe("none");
  });
});

describe("watchNavDirection", () => {
  function fakes() {
    const listeners = new Map<string, (event: unknown) => void>();
    const listen = {
      addEventListener: vi.fn((type: string, fn: (event: unknown) => void) => listeners.set(type, fn)),
      removeEventListener: vi.fn(),
    };
    const root = { setAttribute: vi.fn() };
    return {
      listeners,
      listen,
      asDocument: listen as unknown as NavDirectionDocument,
      asWindow: listen as unknown as NavDirectionWindow,
      root,
    };
  }

  it("sets data-nav-dir on clicks and history steps, and cleans up", () => {
    const doc = fakes();
    const win = fakes();
    const stop = watchNavDirection(doc.root, doc.asDocument, win.asWindow);

    doc.listeners.get("click")?.({ target: target(["a[href], button"]) });
    expect(doc.root.setAttribute).toHaveBeenLastCalledWith("data-nav-dir", "forward");

    win.listeners.get("popstate")?.({});
    expect(doc.root.setAttribute).toHaveBeenLastCalledWith("data-nav-dir", "back");

    stop();
    expect(doc.listen.removeEventListener).toHaveBeenCalledWith("click", expect.any(Function), true);
    expect(win.listen.removeEventListener).toHaveBeenCalledWith("popstate", expect.any(Function));
  });

  it("listens to clicks in the capture phase, before the navigation starts", () => {
    const doc = fakes();
    const win = fakes();
    watchNavDirection(doc.root, doc.asDocument, win.asWindow);
    expect(doc.listen.addEventListener).toHaveBeenCalledWith("click", expect.any(Function), true);
  });
});
