// ---------------------------------------------------------------------------
// libraryPane.ts
// Purpose : Animation Lab: the left pane. A card per animation with a picture of it: a still at its telling moment,
//           the move playing while the pointer is over the card, and (Animate all) a short loop on every visible
//           card. Search box, filter chips and sections (each imported file, the game's third- and first-person
//           moves).
// Usage   : const pane = new LibraryPane(entries, previews, (e) => select(e)); each frame: pane.tick(now, weapon)
// Notes   : Drawing is budgeted per frame (BUDGET_MS) so the lab stays smooth while stills fill in. Live loops are
//           filmstrips (STRIP_FRAMES pictures rendered once per card), so animating every card costs only
//           drawImage calls; the hovered card is rendered for real, every frame.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import type { WeaponId } from "../core/yeet/tuning";
import { durationOf, searchText, sectionOf, thumbTime, viewsOf, weaponFor, type LabEntry, type PlayableEntry } from "./catalog";
import { PREVIEW_SIZE, type PreviewRenderer } from "./previews";
import { GAP_CANDIDATES } from "./gaps";

const BUDGET_MS = 7;
const STRIP_FRAMES = 12;
/** Animate all: strip frames shown per second. */
const STRIP_FPS = 8;

type Filter = "all" | "game" | "gaps" | "clips" | "tp" | "fp";
const FILTERS: [Filter, string][] = [["all", "All"], ["game", "In game"], ["gaps", "Needs animation"],
  ["clips", "Imported"], ["tp", "3rd person"], ["fp", "1st person"]];

interface Card {
  entry: LabEntry;
  el: HTMLButtonElement;
  ctx: CanvasRenderingContext2D | null;
  stillDone: boolean;
  strip: HTMLCanvasElement | null;
  stripDone: number;
  visible: boolean;
}

type PlayableCard = Card & { entry: PlayableEntry; ctx: CanvasRenderingContext2D };
const canPreview = (card: Card): card is PlayableCard => card.ctx !== null;

export class LibraryPane {
  private readonly cards: Card[] = [];
  private readonly host = document.getElementById("cards")!;
  private readonly search = document.getElementById("search") as HTMLInputElement;
  private readonly live = document.getElementById("live") as HTMLInputElement;
  private filter: Filter = "all";
  private hovered: Card | null = null;
  private hoverStart = 0;
  private active: string | null = null;
  private ready = false;
  private readonly observer: IntersectionObserver;

  constructor(entries: LabEntry[], private readonly previews: PreviewRenderer, private readonly onSelect: (e: LabEntry) => void,
    private readonly candidateNames: ReadonlySet<string>) {
    this.observer = new IntersectionObserver((list) => {
      for (const io of list) {
        const card = this.cards.find((c) => c.el === io.target);
        if (card) card.visible = io.isIntersecting;
      }
    }, { root: this.host, rootMargin: "200px" });
    const chips = document.getElementById("filters")!;
    for (const [id, label] of FILTERS) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.dataset.filter = id;
      b.classList.toggle("on", id === this.filter);
      b.setAttribute("aria-pressed", String(id === this.filter));
      b.addEventListener("click", () => {
        this.filter = id;
        for (const x of chips.querySelectorAll("button")) {
          x.classList.toggle("on", x === b);
          x.setAttribute("aria-pressed", String(x === b));
        }
        this.layout();
      });
      chips.append(b);
    }
    this.search.addEventListener("input", () => this.layout());
    for (const entry of entries) this.cards.push(this.makeCard(entry));
    this.layout();
  }

  /** Entries in the order they are shown (filtered), for ↑/↓. */
  shown(): LabEntry[] {
    return [...this.host.querySelectorAll("button.card")].map((el) => this.cards.find((card) => card.el === el)!.entry);
  }

  setActive(id: string): void {
    this.active = id;
    for (const c of this.cards) {
      const on = c.entry.id === id;
      c.el.classList.toggle("active", on);
      c.el.setAttribute("aria-pressed", String(on));
      if (on && !c.el.hidden) c.el.scrollIntoView({ block: "nearest" });
    }
  }

  /** Pictures are out of date (operator or weapon changed): redraw them once `ready` is set again. */
  invalidate(ready: boolean): void {
    this.ready = ready;
    for (const c of this.cards) { c.stillDone = false; c.stripDone = 0; }
  }

  /** Marks entries that do not fit the chosen weapon (gunblade moves with a pistol, etc.). */
  markWeapon(weapon: WeaponId): void {
    for (const c of this.cards) {
      const ws = c.entry.kind === "clip" ? undefined : c.entry.weapons;
      const unfit = !!ws && !ws.includes(weapon);
      c.el.classList.toggle("unfit", unfit);
      c.el.title = unfit ? `Made for ${ws!.join(", ")}` : "";
    }
  }

  tick(now: number, weapon: WeaponId): void {
    if (!this.ready) return;
    const start = performance.now();
    const spent = () => performance.now() - start > BUDGET_MS;
    // 1. the hovered card plays for real
    if (this.hovered && canPreview(this.hovered)) {
      const e = this.hovered.entry;
      const d = durationOf(e, weaponFor(e, weapon));
      this.previews.draw(e, ((now - this.hoverStart) / 1000) % d, this.hovered.ctx);
    }
    const visible = this.cards.filter(canPreview).filter((c) => c.visible && !c.el.hidden && c !== this.hovered);
    // 2. stills, visible cards first
    for (const c of visible) {
      if (spent()) return;
      if (!c.stillDone) { this.previews.draw(c.entry, thumbTime(c.entry, weaponFor(c.entry, weapon)), c.ctx); c.stillDone = true; }
    }
    if (!this.live.checked) return;
    // 3. filmstrips for Animate all, one frame at a time
    for (const c of visible) {
      if (c.stripDone >= STRIP_FRAMES) continue;
      if (spent()) break;
      if (!c.strip) { c.strip = document.createElement("canvas"); c.strip.width = PREVIEW_SIZE.w * STRIP_FRAMES; c.strip.height = PREVIEW_SIZE.h; }
      const sctx = c.strip.getContext("2d")!;
      const i = c.stripDone;
      // draw into the card first (the renderer's canvas is the source), then keep a copy in the strip
      this.previews.draw(c.entry, (durationOf(c.entry, weaponFor(c.entry, weapon)) * i) / STRIP_FRAMES, c.ctx);
      sctx.drawImage(c.ctx.canvas, i * PREVIEW_SIZE.w, 0);
      c.stripDone++;
    }
    // 4. play the finished strips
    for (const c of visible) {
      if (!c.strip || c.stripDone < STRIP_FRAMES) continue;
      const loop = Math.max(durationOf(c.entry, weaponFor(c.entry, weapon)), STRIP_FRAMES / STRIP_FPS);
      const i = Math.floor(((now / 1000) % loop) / loop * STRIP_FRAMES);
      c.ctx.drawImage(c.strip, i * PREVIEW_SIZE.w, 0, PREVIEW_SIZE.w, PREVIEW_SIZE.h, 0, 0, PREVIEW_SIZE.w, PREVIEW_SIZE.h);
    }
  }

  private makeCard(entry: LabEntry): Card {
    const el = document.createElement("button");
    el.className = "card";
    el.type = "button";
    const meta = document.createElement("div");
    meta.className = "meta";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = entry.name;
    const sub = document.createElement("div");
    sub.className = "sub";
    const views = viewsOf(entry);
    const badges: [string, string][] = [];
    if (entry.kind === "clip") badges.push(["clip", "GLB"]);
    if (entry.kind === "gap") {
      const candidate = GAP_CANDIDATES[entry.id];
      const label = candidate && this.candidateNames.has(candidate.clip)
        ? (candidate.reference ? "Reference clip" : "Candidate clip")
        : entry.fallback ? "Fallback available" : "No preview";
      badges.push(["gap", label]);
    }
    if (views.tp) badges.push(["tp", "3P"]);
    if (views.fp) badges.push(["fp", "1P"]);
    for (const [cls, text] of badges) { const b = document.createElement("span"); b.className = `badge ${cls}`; b.textContent = text; sub.append(b); }
    meta.append(name, sub);
    let ctx: CanvasRenderingContext2D | null = null;
    if (entry.kind === "gap") {
      el.classList.add("gap");
    } else {
      const dur = document.createElement("span");
      dur.textContent = entry.kind === "clip" ? `${entry.duration.toFixed(2)} s` : "code";
      sub.append(dur);
      const canvas = document.createElement("canvas");
      canvas.width = PREVIEW_SIZE.w;
      canvas.height = PREVIEW_SIZE.h;
      canvas.setAttribute("aria-hidden", "true");
      el.append(canvas);
      ctx = canvas.getContext("2d")!;
    }
    el.append(meta);
    el.setAttribute("aria-label", `${entry.name}, ${sectionOf(entry)}`);
    const card: Card = { entry, el, ctx, stillDone: false, strip: null, stripDone: 0, visible: false };
    el.addEventListener("click", () => this.onSelect(entry));
    el.addEventListener("pointerenter", () => { this.hovered = card; this.hoverStart = performance.now(); });
    el.addEventListener("pointerleave", () => { if (this.hovered === card) { this.hovered = null; card.stillDone = false; } });
    if (ctx) this.observer.observe(el);
    return card;
  }

  /** Puts the cards under their section headings, hiding what the search and filter leave out. */
  private layout(): void {
    const q = this.search.value.trim().toLowerCase();
    this.host.replaceChildren();
    const sections = new Map<string, HTMLDivElement>();
    let n = 0;
    for (const c of this.cards) {
      const views = viewsOf(c.entry);
      const pass = (this.filter === "all" || (this.filter === "clips" && c.entry.kind === "clip")
        || (this.filter === "game" && c.entry.kind === "procedural") || (this.filter === "gaps" && c.entry.kind === "gap")
        || (this.filter === "tp" && views.tp) || (this.filter === "fp" && views.fp))
        && (!q || searchText(c.entry).includes(q));
      c.el.hidden = !pass;
      if (!pass) continue;
      n++;
      const key = sectionOf(c.entry);
      let grid = sections.get(key);
      if (!grid) {
        const h = document.createElement("div");
        h.className = "section";
        h.textContent = key;
        grid = document.createElement("div");
        grid.className = "grid";
        sections.set(key, grid);
        this.host.append(h, grid);
      }
      grid.append(c.el);
    }
    this.hovered = null;
    this.live.disabled = this.filter === "gaps";
    if (!n) {
      const empty = document.createElement("p");
      empty.className = "info";
      empty.textContent = q ? "No animations match your search." : "No animations in this view.";
      this.host.append(empty);
    }
    document.getElementById("count")!.textContent = `${n} of ${this.cards.length}`;
    if (this.active) this.setActive(this.active);
  }
}
