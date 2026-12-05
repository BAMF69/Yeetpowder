// ---------------------------------------------------------------------------
// workspace.test.ts
// Purpose : The dev workspace's tab rules (src/lab/workspace.ts): links between tools resolve to the right tab, the
//           start tab comes from the hash or the last one used, and every tab's page exists.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-30
// ---------------------------------------------------------------------------
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { startTab, TABS, tabForUrl } from "../src/lab/workspace";

const BASE = "http://localhost:5173/animation-lab.html";

describe("dev workspace tabs", () => {
  it("links inside a tool resolve to its tab", () => {
    expect(tabForUrl("./?play&art-preview=approved&grip-editor", BASE)?.id).toBe("third-person");
    expect(tabForUrl("./?play&art-preview=approved&grip-editor=first-person", BASE)?.id).toBe("first-person");
    expect(tabForUrl("./?play&art-preview=weapon-animations&reload-editor", BASE)?.id).toBe("reloads");
    expect(tabForUrl("./?play&art-preview=weapon-animations", BASE)?.id).toBe("weapon-sandbox");
    expect(tabForUrl("/scope-editor.html", BASE)?.id).toBe("scope");
    expect(tabForUrl("/reticle-editor.html", BASE)?.id).toBe("reticle");
    expect(tabForUrl("animation-lab.html", BASE)?.id).toBe("lab");
  });

  it("leaves other links alone", () => {
    expect(tabForUrl("./?play", BASE)).toBeNull();
    expect(tabForUrl("https://www.mixamo.com/", BASE)).toBeNull();
    expect(tabForUrl("docs/ARCHITECTURE.md", BASE)).toBeNull();
  });

  it("starts on the hash's tab, else the remembered one, else the lab", () => {
    expect(startTab("#reloads", "scope").id).toBe("reloads");
    expect(startTab("", "scope").id).toBe("scope");
    expect(startTab("#nope", null).id).toBe("lab");
  });

  it("every tab opens a page that exists, and grip editors start in play", () => {
    for (const t of TABS) {
      const page = new URL(t.url, BASE).pathname.slice(1) || "index.html";
      expect(existsSync(page), `${t.id}: ${page}`).toBe(true);
      if (t.url.includes("grip-editor")) expect(new URL(t.url, BASE).searchParams.has("play"), t.id).toBe(true);
    }
    expect(new Set(TABS.map((t) => t.id)).size).toBe(TABS.length);
  });
});

// ---------------------------------------------------------------------------
// End of workspace.test.ts
// ---------------------------------------------------------------------------
