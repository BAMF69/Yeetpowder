// ---------------------------------------------------------------------------
// arenaOverlay.ts
// Purpose : The shared-screen pieces of couch play in the Blast Zone look (ADR 0009 palette, ADR 0010 flow): the
//           match bar at the top, the Tab scoreboard, and on a TV the join card (big QR code before anyone joins,
//           a smaller one in a free corner after) that lets phones scan in as controllers.
// Usage   : const ov = new ArenaOverlay();  ov.bar(text, buttons);  ov.board(rows | null);
//           TV: ov.join({ code, link, views, phase, captain, fail })  each frame (cheap: redraws only on change)
// Notes   : Cream stencil on gunmetal plates, hot pink only for the call to action. The QR is drawn in the page
//           (roomQr.ts, no online service sees the room link). Where the small card sits follows the split layout:
//           1 view: top right; 2 stacked: the middle of the divider; 3: the empty fourth quadrant; 4: hidden.
//           Layers: z 9, above the per-view HUDs (z 5-8) and under the shell's screens (z 10) so pause covers it.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-28
// ---------------------------------------------------------------------------
import { roomQrSvg } from "./net/roomQr";

const CSS = `
.ya { --cream: #e8dcc4; --dim: #a9a08d; --pink: #ff2e88; --ink: #141416;
  --stencil: "Saira Stencil One", "Black Ops One", Impact, sans-serif; --num: Teko, "Arial Narrow", sans-serif;
  --k: var(--ui-scale, 1); --tk: calc(var(--ui-scale, 1) * var(--text-scale, 1)); color: var(--cream); font-family: var(--num); }
.ya-plate { background: linear-gradient(180deg, #34363b, #222327 60%, #1b1c1f);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 -2px 0 rgba(0,0,0,.6), inset 0 0 0 1px #0d0d0e;
  clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px); }
.ya-sten { font-family: var(--stencil); letter-spacing: .06em; text-transform: uppercase; }
.ya-bar { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 9; padding: 4px 12px 2px;
  font: 500 calc(15px * var(--tk))/1.1 var(--num); letter-spacing: .06em; text-transform: uppercase; text-align: center;
  max-width: 92vw; max-height: 85vh; overflow: auto; }
.ya-bar .ya-title { font-family: var(--stencil); font-size: calc(14px * var(--tk)); }
.ya-bar .ya-row { color: var(--dim); }
.ya-bar button { font: 400 calc(15px * var(--tk))/1 var(--stencil); letter-spacing: .06em; text-transform: uppercase; color: var(--ink);
  background: var(--cream); border: 0; padding: 7px 12px 5px; margin: 6px 4px 2px; cursor: pointer;
  clip-path: polygon(5px 0, 100% 0, 100% calc(100% - 5px), calc(100% - 5px) 100%, 0 100%, 0 5px); }
.ya-bar button.cta { background: var(--pink); color: #fff; }
/* compact bar (spectating): one row, the title then small icon chips; the keys say the same thing (arrows cycle) */
.ya-bar.inline { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 12px; }
.ya-bar.inline .ya-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 46vw; padding-top: 2px; }
.ya-bar.inline .ya-title i { font-style: normal; font-family: var(--num); color: var(--dim); margin-right: .5em; }
.ya-bar button.ya-ic { width: calc(28px * var(--k)); height: calc(28px * var(--k)); padding: 0; margin: 0; display: inline-grid; place-items: center;
  background: rgba(0,0,0,.35); color: var(--cream); box-shadow: inset 0 0 0 1px rgba(232,220,196,.45); }
.ya-bar button.ya-ic:hover, .ya-bar button.ya-ic:focus-visible, .ya-bar button.ya-ic.on { background: var(--cream); color: var(--ink); outline: none; }
.ya-bar button.ya-ic svg { width: 58%; height: 58%; fill: currentColor; }
.ya-board { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 9; padding: 18px 26px 14px;
  min-width: min(360px, 80vw); font: 600 calc(22px * var(--tk))/1.25 var(--num); letter-spacing: .04em; }
.ya-board h2 { margin: 0 0 8px; font: 400 calc(24px * var(--tk))/1 var(--stencil); letter-spacing: .08em; }
.ya-board div { display: flex; justify-content: space-between; gap: 24px; text-transform: uppercase; }
.ya-board i { font-style: normal; color: var(--dim); }
/* the TV's join card: big before anyone joins, small in a free corner after */
.ya-join { position: fixed; z-index: 9; display: none; align-items: center; gap: calc(18px * var(--k)); padding: calc(18px * var(--k)); }
.ya-join.on { display: flex; }
.ya-join .qr { background: #fff; padding: 6px; line-height: 0; }
.ya-join .qr svg { width: 100%; height: 100%; }
.ya-join .txt { display: flex; flex-direction: column; gap: 4px; }
.ya-join .cta { font: 400 calc(30px * var(--tk))/1 var(--stencil); letter-spacing: .06em; color: var(--pink); }
.ya-join .code { font: 600 calc(54px * var(--tk))/.9 var(--num); letter-spacing: .14em; }
.ya-join .link { font: 500 calc(17px * var(--tk))/1.1 var(--num); color: var(--dim); letter-spacing: .03em; word-break: break-all; }
.ya-join .note { font: 500 calc(18px * var(--tk))/1.15 var(--num); letter-spacing: .04em; text-transform: uppercase; max-width: 34ch; }
.ya-join.big { left: 50%; top: 50%; transform: translate(-50%, -50%); }
.ya-join.local { right: max(8px, env(safe-area-inset-right)); top: 14%; left: auto; transform: none; max-width: min(36vw, 360px); max-height: 70vh; overflow: auto; flex-wrap: wrap; }
.ya-join.local .qr { width: min(25vmin, 165px); height: min(25vmin, 165px); }
.ya-join.big .qr { width: min(38vh, 34vw); height: min(38vh, 34vw); }
.ya-join.small { gap: 10px; padding: 8px 10px; }
.ya-join.small .qr { width: min(15vh, 13vw); height: min(15vh, 13vw); padding: 4px; }
.ya-join.small .cta { font-size: calc(17px * var(--tk)); }
.ya-join.small .code { font-size: calc(30px * var(--tk)); }
.ya-join.small .link, .ya-join.small .note { display: none; }
.ya-join.small .status { font: 500 calc(14px * var(--tk))/1.1 var(--num); text-transform: uppercase; color: var(--dim); max-width: 18ch; }
.ya-join.at-1 { right: 12px; top: 12px; }
.ya-join.at-2 { left: 50%; top: 50%; transform: translate(-50%, -50%); } /* between the crosshairs, clear of the plates */
.ya-join.at-3 { left: 75%; top: 75%; transform: translate(-50%, -50%); }
.ya-join.at-3 .qr { width: min(26vh, 22vw); height: min(26vh, 22vw); }
.ya-ask { position: fixed; left: 50%; bottom: 14%; transform: translateX(-50%); z-index: 40; display: flex; flex-direction: column; gap: 6px; padding: 10px 14px; pointer-events: auto; }
.ya-ask[hidden] { display: none; }
.ya-ask .row { display: flex; align-items: center; gap: 10px; font: 400 calc(18px * var(--tk))/1 var(--stencil); text-transform: uppercase; color: var(--cream); }
.ya-ask button { font: 400 calc(15px * var(--tk))/1 var(--stencil); text-transform: uppercase; letter-spacing: .06em; padding: 6px 12px; border: 0; cursor: pointer; background: var(--cream); color: #1b1c1f; }
.ya-ask button.cta { background: var(--pink); color: #fff; }
.ya-ask .hint { font: 500 calc(13px * var(--tk))/1.1 var(--num); text-transform: uppercase; color: var(--dim); }
`;

/** A phone waiting for the host's answer (couchGuard.ts): its question and the two buttons. */
export interface JoinAsk { id: number; question: string; allow: { text: string; action: () => void }; deny: { text: string; action: () => void } }

/** A bar button: text (also the chip's name), what it does, and optionally an icon path (16x16) and a lit state. */
export interface BarButton { text: string; action: () => void; icon?: string; on?: boolean }

/** Icons for the spectator's chips (16x16). */
export const BAR_ICONS = {
  prev: "M11 2v12L3 8z",
  next: "M5 2v12l8-6z",
  overview: "M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z",
  exit: "M3 1.5 8 6.5l5-5 1.5 1.5-5 5 5 5-1.5 1.5-5-5-5 5L1.5 13l5-5-5-5z",
};

export interface JoinState {
  /** The room code, or "" while the room is still opening. */
  code: string;
  /** The link a phone's camera opens (tvCouch.ts padLink). */
  link: string;
  /** Views on the TV right now (joined phones). */
  views: number;
  /** Can another phone join (fewer than four in, match not just ended)? */
  open: boolean;
  local?: boolean;
  /** A line under the code: warm-up, waiting for the captain, why the room could not open. */
  status: string;
  note?: string;
}

export class ArenaOverlay {
  private readonly style = document.createElement("style");
  private readonly barEl = document.createElement("div");
  private readonly boardEl = document.createElement("div");
  private readonly joinEl = document.createElement("div");
  private readonly askEl = document.createElement("div");
  private askKey = "";
  private joinKey = "";
  private shownLink = "";

  constructor() {
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.barEl.className = "ya ya-plate ya-bar";
    this.boardEl.className = "ya ya-plate ya-board"; this.boardEl.hidden = true;
    this.joinEl.className = "ya ya-plate ya-join";
    this.joinEl.innerHTML = `<div class="qr"></div><div class="txt"><div class="cta ya-sten">Scan to join</div><div class="code"></div><div class="link"></div><div class="note"></div><div class="status"></div></div>`;
    this.askEl.className = "ya ya-plate ya-ask"; this.askEl.hidden = true;
    this.askEl.setAttribute("role", "alert");
    document.body.append(this.barEl, this.boardEl, this.joinEl, this.askEl);
  }

  /**
   * Phones asking to join (streamer protection): one row each, "<name> wants to join" with Allow and Deny for the
   * mouse and keyboard (Tab, Enter); a pad answers from the pause menu, which the hint names. Redraws only on change.
   */
  asks(list: JoinAsk[], hint: string): void {
    const key = JSON.stringify([list.map((a) => [a.id, a.question]), hint]);
    if (key === this.askKey) return;
    this.askKey = key;
    this.askEl.hidden = !list.length;
    this.askEl.replaceChildren();
    for (const a of list) {
      const row = document.createElement("div"); row.className = "row";
      const q = document.createElement("span"); q.textContent = a.question;
      const button = (b: { text: string; action: () => void }, cls: string) => {
        const e = document.createElement("button"); e.type = "button"; e.textContent = b.text; e.className = cls; e.onclick = b.action; return e;
      };
      row.append(q, button(a.allow, "cta"), button(a.deny, ""));
      this.askEl.append(row);
    }
    const h = document.createElement("div"); h.className = "hint"; h.textContent = hint;
    if (list.length) this.askEl.append(h);
  }

  /**
   * The top bar: a title line, optional rows, then buttons (the first text button is the pink call to action).
   * Buttons with an `icon` (16x16 path) become small icon chips named by their text, and the bar goes to one row.
   */
  bar(title: string, rows: string[] = [], buttons: BarButton[] = [], label = "", results: boolean | "lobby" = false): void {
    if (results) this.barEl.dataset.padMenu = results === "lobby" ? "lobby" : "results";
    else delete this.barEl.dataset.padMenu;
    this.barEl.replaceChildren();
    const inline = buttons.some((b) => b.icon);
    this.barEl.classList.toggle("inline", inline);
    const t = document.createElement("div"); t.className = "ya-title"; t.textContent = title; this.barEl.append(t);
    if (label) { const i = document.createElement("i"); i.textContent = label; t.prepend(i); }
    for (const r of rows) { const d = document.createElement("div"); d.className = "ya-row"; d.textContent = r; this.barEl.append(d); }
    let cta = false;
    for (const b of buttons) {
      const e = document.createElement("button"); e.type = "button"; e.onclick = b.action;
      if (b.icon) {
        e.className = `ya-ic${b.on ? " on" : ""}`; e.title = b.text; e.setAttribute("aria-label", b.text);
        e.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${b.icon}"/></svg>`;
      } else {
        e.textContent = b.text;
        if (!cta) { e.className = "cta"; cta = true; }
      }
      this.barEl.append(e);
    }
  }

  /** Just the bar's title (the clock ticks every frame without rebuilding its buttons). */
  barTitle(text: string): void {
    const t = this.barEl.firstElementChild;
    if (t && t.textContent !== text) t.textContent = text;
  }

  showBar(on: boolean): void { this.barEl.style.display = on ? "" : "none"; }

  /** The Tab scoreboard: rows of [name, score], or null to hide it. */
  board(rows: [string, string][] | null): void {
    this.boardEl.hidden = !rows;
    if (!rows) return;
    this.boardEl.replaceChildren();
    const h = document.createElement("h2"); h.textContent = "Scoreboard"; this.boardEl.append(h);
    for (const [name, score] of rows) {
      const d = document.createElement("div"); const n = document.createElement("span"); n.textContent = name;
      const s = document.createElement("i"); s.textContent = score; d.append(n, s); this.boardEl.append(d);
    }
  }

  /**
   * The TV's join card, pseudocode:
   *   no views yet -> big, centred: QR, code, link, how it works
   *   1-3 views    -> small, in the free spot of the split layout (class at-N)
   *   full / shut  -> hidden
   */
  join(s: JoinState | null): void {
    const show = !!s && (s.open || s.views === 0);
    const key = s ? `${show}|${s.views}|${s.code}|${s.status}` : "off";
    if (key === this.joinKey) return;
    this.joinKey = key;
    this.joinEl.classList.toggle("on", show);
    if (!s || !show) return;
    const big = s.views === 0 || s.local === true;
    this.joinEl.className = `ya ya-plate ya-join on ${s.local ? "local" : big ? "big" : `small at-${s.views}`}`;
    const q = (sel: string) => this.joinEl.querySelector(sel) as HTMLElement;
    if (s.code && s.link !== this.shownLink) { this.shownLink = s.link; q(".qr").innerHTML = roomQrSvg(s.link); }
    q(".qr").style.visibility = s.code ? "visible" : "hidden";
    q(".cta").textContent = s.local ? "Scan for local split-screen" : "Scan to join";
    q(".code").textContent = s.code || "· · · ·";
    q(".link").textContent = s.code ? s.link : "";
    q(".note").textContent = s.note ?? "Point a phone camera at the code. Each phone is a controller: up to 4 players, and the screen splits as you join.";
    q(".status").textContent = s.status;
  }

  dispose(): void {
    this.style.remove(); this.barEl.remove(); this.boardEl.remove(); this.joinEl.remove(); this.askEl.remove();
  }
}

// ---------------------------------------------------------------------------
// End of arenaOverlay.ts
// ---------------------------------------------------------------------------
