// ---------------------------------------------------------------------------
// workspace.ts (workspace.html, dev server only)
// Purpose : One dev workspace for the art tools: the Animation Lab, the grip editors, the reload editor,
//           the scope editor and the reticle editor. Each tool runs as its own page in an iframe,
//           loaded the first time its tab opens and kept alive after, so switching tabs keeps your place.
// Usage   : python tools/dev.py run, open /workspace.html (or /workspace.html#third-person to start on a tab).
//           A link inside a tool to another tool (the lab's "First-person grip editor") switches tabs instead of
//           opening a window. Reload reloads only the open tab; Pop out opens it in its own window.
// Notes   : The tools are unchanged and still work on their own URLs. Each live tab keeps its own WebGL context.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-30
// ---------------------------------------------------------------------------

export interface Tab {
  id: string;
  label: string;
  /** The tool's own page, relative to the workspace. */
  url: string;
  hint: string;
}

export const TABS: readonly Tab[] = [
  { id: "lab", label: "Animation Lab", url: "animation-lab.html", hint: "Every clip and game move on every operator and weapon" },
  { id: "third-person", label: "Third-person grips", url: "./?play&art-preview=approved&grip-editor", hint: "Hands, gun, feet, torso and head per weapon (exports v5 JSON)" },
  { id: "first-person", label: "First-person grips", url: "./?play&art-preview=approved&grip-editor=first-person", hint: "The viewmodel's hands and gun per weapon (saved in this browser)" },
  { id: "reloads", label: "Reload Editor", url: "./?play&art-preview=weapon-animations&reload-editor", hint: "Scrub and edit the game’s reload keyframes in either camera" },
  { id: "weapon-sandbox", label: "Weapon sandbox", url: "./?play&art-preview=weapon-animations", hint: "Fire and reload every weapon in first or third person" },
  { id: "scope", label: "Scope editor", url: "scope-editor.html", hint: "Scope mounts per weapon" },
  { id: "reticle", label: "Reticle Editor", url: "reticle-editor.html", hint: "Hip-fire reticles, scoped marks and optical overlays" },
];

const STORE_KEY = "yeetpowder.workspace.tab";

/** Which tab a link inside a tool points at, or null for anything else (resolved against base). */
export function tabForUrl(href: string, base: string): Tab | null {
  let u: URL;
  try { u = new URL(href, base); } catch { return null; }
  if (u.origin !== new URL(base).origin) return null;
  const page = u.pathname.split("/").pop() ?? "";
  if (page === "" || page === "index.html") {
    if (u.searchParams.get("art-preview") === "weapon-animations") {
      return TABS.find((t) => t.id === (u.searchParams.has("reload-editor") ? "reloads" : "weapon-sandbox"))!;
    }
    if (!u.searchParams.has("grip-editor")) return null;
    return TABS.find((t) => t.id === (u.searchParams.get("grip-editor") === "first-person" ? "first-person" : "third-person"))!;
  }
  return TABS.find((t) => t.url === page) ?? null;
}

/** The tab to open first: the hash, else the last one used, else the lab. */
export function startTab(hash: string, remembered: string | null): Tab {
  const id = hash.replace(/^#/, "");
  return TABS.find((t) => t.id === id) ?? TABS.find((t) => t.id === remembered) ?? TABS[0];
}

function init(): void {
  const bar = document.getElementById("tabs")!;
  const frames = document.getElementById("frames")!;
  const hint = document.getElementById("hint")!;
  const live = new Map<string, HTMLIFrameElement>();
  let current: Tab | null = null;

  const remember = (id: string) => { try { localStorage.setItem(STORE_KEY, id); } catch { /* storage blocked */ } };
  const recall = (): string | null => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };

  /** Links in a tool that point at another tool switch tabs (same origin, so the frame's document is readable). */
  const hookLinks = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.addEventListener("click", (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const tab = tabForUrl(a.getAttribute("href")!, frame.contentWindow!.location.href);
      if (!tab) return;
      e.preventDefault();
      open(tab, new URL(a.href).href);
    }, true);
  };

  const frameFor = (tab: Tab, url?: string): HTMLIFrameElement => {
    const target = new URL(url ?? tab.url, location.href);
    if (target.searchParams.has("play")) target.searchParams.set("nomusic", "");
    let f = live.get(tab.id);
    if (!f) {
      f = document.createElement("iframe");
      f.title = tab.label;
      f.allow = "fullscreen; pointer-lock; autoplay; gamepad";
      f.addEventListener("load", () => hookLinks(f!));
      f.src = target.href;
      frames.appendChild(f);
      live.set(tab.id, f);
      bar.querySelector(`[data-tab="${tab.id}"]`)?.classList.add("live");
    } else if (url && f.contentWindow?.location.href !== target.href) {
      f.src = target.href;
    }
    return f;
  };

  function open(tab: Tab, url?: string): void {
    const f = frameFor(tab, url);
    current = tab;
    for (const [id, el] of live) el.classList.toggle("on", id === tab.id);
    for (const b of bar.querySelectorAll<HTMLButtonElement>("[data-tab]")) b.classList.toggle("on", b.dataset.tab === tab.id);
    hint.textContent = tab.hint;
    document.title = `${tab.label} · Dev Workspace`;
    history.replaceState(null, "", `#${tab.id}`);
    remember(tab.id);
    f.focus();
  }

  for (const t of TABS) {
    const b = document.createElement("button");
    b.dataset.tab = t.id;
    b.textContent = t.label;
    b.title = t.hint;
    b.addEventListener("click", () => open(t));
    bar.appendChild(b);
  }
  document.getElementById("reload")!.addEventListener("click", () => {
    if (current) live.get(current.id)?.contentWindow?.location.reload();
  });
  document.getElementById("popout")!.addEventListener("click", () => {
    if (!current) return;
    const f = live.get(current.id);
    window.open(f?.contentWindow?.location.href ?? current.url, "_blank", "noopener");
  });
  window.addEventListener("hashchange", () => open(startTab(location.hash, current?.id ?? null)));
  open(startTab(location.hash, recall()));
  (window as unknown as { workspace: unknown }).workspace = { TABS, open: (id: string) => { const t = TABS.find((x) => x.id === id); if (t) open(t); }, live };
}

if (typeof document !== "undefined" && document.getElementById("tabs")) init();

// ---------------------------------------------------------------------------
// End of workspace.ts
// ---------------------------------------------------------------------------
