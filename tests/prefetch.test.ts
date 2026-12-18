// The title-intro prefetch (src/game/prefetch.ts) must ask for the files the warm start's loaders really load: a
// renamed file would be downloaded for nothing and the real one would still wait. Every URL must exist in public/.
import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { prefetchFiles, warmFileUrls } from "../src/game/prefetch";

vi.mock("../src/shell/app", () => ({ shell: { params: new URLSearchParams() } }));

describe("title-intro prefetch", () => {
  it("lists only files that ship, once each", () => {
    const urls = warmFileUrls("navy");
    expect(urls.length).toBeGreaterThan(50);
    expect(new Set(urls).size).toBe(urls.length);
    const missing = urls.filter((url) => !existsSync(`public/${url}`));
    expect(missing).toEqual([]);
  });

  it("reads every body and survives failures", async () => {
    const read = vi.fn(async () => new ArrayBuffer(1));
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "b") throw new Error("offline");
      return { ok: true, arrayBuffer: read } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
    await prefetchFiles(["a", "b", "c"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
