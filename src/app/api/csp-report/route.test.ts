import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

function post(body: string, headers: Record<string, string> = {}) {
  return POST(
    new Request("https://librum.al/api/csp-report", {
      method: "POST",
      headers: { "content-type": "application/csp-report", ...headers },
      body,
    }),
  );
}

const GOOD = JSON.stringify({
  "csp-report": {
    "document-uri": "https://librum.al/dhurata/secret-token",
    "effective-directive": "img-src",
    "blocked-uri": "https://evil.example/a.gif",
  },
});

describe("37 POST /api/csp-report", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs one cleaned line and answers 204 with no body", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post(GOOD);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[csp-report] {"directive":"img-src","blocked":"https://evil.example","page":"/dhurata/…"}',
    );
  });

  it.each([
    ["junk", "{nope"],
    ["empty", ""],
  ])("%s: 204, nothing logged", async (_name, body) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await post(body)).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a body over 16 KB is dropped unread or unlogged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const big = JSON.stringify({ "csp-report": { "effective-directive": "img-src", pad: "x".repeat(17000) } });
    expect((await post(big)).status).toBe(204);
    expect((await post(GOOD, { "content-length": "999999" })).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a streamed body with no content-length is cut off past 16 KB, not read to the end", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let pulls = 0;
    let cancelled = false;
    const chunk = new TextEncoder().encode("x".repeat(4096));
    const body = new ReadableStream<Uint8Array>({
      // 100 chunks (400 KB), then the end: bounded, so a regression that
      // reads the whole body fails the pull count instead of hanging.
      pull(controller) {
        pulls += 1;
        if (pulls > 100) controller.close();
        else controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request("https://librum.al/api/csp-report", {
      method: "POST",
      body,
      // @ts-expect-error -- Node needs duplex for a streamed request body.
      duplex: "half",
    });
    expect(req.headers.get("content-length")).toBeNull();
    expect((await POST(req)).status).toBe(204);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(10);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a streamed report under the cap is still logged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bytes = new TextEncoder().encode(GOOD);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 20));
        controller.enqueue(bytes.slice(20));
        controller.close();
      },
    });
    // @ts-expect-error -- Node needs duplex for a streamed request body.
    const req = new Request("https://librum.al/api/csp-report", { method: "POST", body, duplex: "half" });
    expect((await POST(req)).status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
