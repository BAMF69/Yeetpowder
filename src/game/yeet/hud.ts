// ---------------------------------------------------------------------------
// hud.ts
// Purpose : The toy's HTML overlay over the 3D view: crosshair and hit marker, weapon slots, copter heat bar, speed,
//           comic text pops ("BLAM!", "YEET!", "BONK!"), stars circling the crosshair while stunned, speed lines on
//           launches, a kill feed with funny verbs, a controls hint, and "Click to play" while the mouse is free.
// Usage   : const hud = new YeetHud(hostEl, weaponNames); hud.pop("YEET!"); hud.update(state) each frame;
//           hud.dispose() when the world closes.
// Notes   : Sits under the shell's screens (z-index 5 < #shell 10), pointer-events off: clicks reach the canvas.
//           Text sizes follow the player's ui_scale through the --ui-scale CSS variable the shell sets on #shell
//           (read here with a fallback of 1). reduce_motion turns the pop wobble and speed lines off.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export interface HudState {
  weapon: number;
  heat: number; // 0..1
  overheated: boolean;
  showHeat: boolean;
  speed: number;
  stunned: boolean;
  locked: boolean;
  autoplay: boolean;
  /** 0..1: how strong the speed lines are. */
  rush: number;
  reduceMotion: boolean;
  scoped: "sniper" | "reaper" | null;
  tips: string;
  tipsEnabled: boolean;
  /** Which guns you own (slots of the others are greyed out). */
  owned: boolean[];
  /** 0..1 health, or null when nothing can hurt you (Sandbox). */
  hp: number | null;
  /** Shown big in the middle while knocked out ("" when not). */
  banner: string;
  /** Dummies knocked out this run, or null to hide the counter. */
  kos: number | null;
  level: string;
  /** 0..1 sprint stamina, and whether you are winded (emptied it). */
  stamina: number;
  winded: boolean;
  /** Tumbling: show the tip. */
  tumbling: boolean;
  /** Rounds in the magazine and its size; reload progress 0..1 (0 = not reloading). */
  ammo: number;
  magSize: number;
  reload: number;
  /** A second ammo line (the Rocket Axe's grenade launcher), or "". */
  extra?: string;
}

const CSS = `
.yh { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: system-ui, "Segoe UI", sans-serif;
  color: #fff; --s: var(--ui-scale, 1); }
.yh-cross { position: absolute; left: 50%; top: 50%; width: 22px; height: 22px; transform: translate(-50%, -50%); }
.yh-cross::before, .yh-cross::after { content: ""; position: absolute; background: #fff; box-shadow: 0 0 2px #000; }
.yh-cross::before { left: 10px; top: 2px; width: 2px; height: 18px; }
.yh-cross::after { top: 10px; left: 2px; height: 2px; width: 18px; }
.yh-hit { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; transform: translate(-50%, -50%) rotate(45deg);
  opacity: 0; transition: opacity 0.12s; }
.yh-hit::before, .yh-hit::after { content: ""; position: absolute; background: #ff5252; }
.yh-hit::before { left: 14px; top: 0; width: 3px; height: 30px; }
.yh-hit::after { top: 14px; left: 0; height: 3px; width: 30px; }
.yh-hit.on { opacity: 1; transition: none; }
.yh-stars { position: absolute; left: 50%; top: 50%; width: 0; height: 0; display: none; }
.yh-stars span { position: absolute; font-size: calc(26px * var(--s)); color: #ffd84a; text-shadow: 0 0 3px #000;
  transform: translate(-50%, -50%); }
.yh-slots { position: absolute; left: 18px; right: 18px; bottom: 18px; display: flex; gap: 4px; justify-content: flex-end; }
/* the shell's subtitle bar (announcer, sound captions) sits above the weapon slots while playing */
#subtitles { bottom: calc(6vh + 64px); }
.yh-debugtag { position: absolute; transform: translate(-50%, -100%); font: 12px ui-monospace, monospace; color: #fff;
  background: rgba(0, 0, 0, 0.65); padding: 2px 6px; border-radius: 3px; white-space: nowrap; display: none; }
.yh-slot { background: rgba(20, 24, 34, 0.65); border: 3px solid rgba(255, 255, 255, 0.25); border-radius: 14px;
  padding: 6px 6px; min-width: 0; text-align:center; font-weight: 800; font-size: calc(clamp(10px,1.1vw,15px) * var(--s)); }
.yh-slot b { color: #ffd84a; margin-right: 6px; }
.yh-slot.on { border-color: #ffd84a; background: rgba(60, 50, 10, 0.75); transform: translateY(-4px); }
.yh-heat { position: absolute; left: 50%; bottom: 70px; width: 260px; transform: translateX(-50%); display: none; }
.yh-heat .bar { height: 14px; border-radius: 7px; background: rgba(0, 0, 0, 0.5); overflow: hidden; border: 2px solid #fff5; }
.yh-heat .fill { height: 100%; width: 0; background: linear-gradient(90deg, #ffd84a, #ff7043, #e53935); }
.yh-heat .lbl { text-align: center; font-weight: 800; font-size: calc(14px * var(--s)); text-shadow: 0 0 3px #000; }
.yh-heat.hot .lbl { color: #ff5252; }
.yh-speed { position: absolute; left: 18px; bottom: 85px; font-weight: 800; font-size: calc(18px * var(--s));
  background: rgba(20, 24, 34, 0.65); padding: 6px 12px; border-radius: 14px; }
.yh-hint { position: absolute; left: 18px; top: calc(54px * var(--s)); font-size: calc(13px * var(--s)); opacity: 0.85;
  background: rgba(20, 24, 34, 0.55); padding: 6px 10px; border-radius: 10px; max-width: 46vw; line-height: 1.5; }
.yh-hint .full { display: none; }
.yh-hint.open .full { display: inline; }
.yh-hint.open .chip { display: none; }
/* the list is keys and mouse buttons: no use on a phone or tablet */
@media (pointer: coarse) { .yh-hint { display: none; } }
/* touch controls (src/game/touchControls.ts) own the bottom right: the slots go to the top as tap targets, the ammo
   count to the bottom middle, and "Click to play" never shows (no mouse to lock) */
.yh.touch .yh-hint, .yh.touch .yh-click { display: none !important; }
.yh.touch .yh-slots { right: auto; bottom: auto; left: 50%; top: calc(12px + 34px * var(--s)); transform: translateX(-50%);
  flex-wrap: wrap; justify-content: center; max-width: 70vw; gap: 6px; z-index: 7; }
.yh.touch .yh-slot { pointer-events: auto; touch-action: none; font-size: calc(13px * var(--s)); padding: 5px 9px; }
.yh.touch .yh-slot.on { transform: translateY(2px); }
.yh.touch .yh-ammo { right: auto; left: 50%; bottom: 14px; transform: translateX(-50%); text-align: center; }
.yh.touch .yh-ammo .rl { margin: 4px auto 0; }
.yh-feed { position: absolute; right: 18px; top: 14px; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.yh-feed div { background: rgba(20, 24, 34, 0.7); padding: 4px 10px; border-radius: 8px; font-weight: 700;
  font-size: calc(14px * var(--s)); animation: yh-fade 4s forwards; }
.yh-feed em { color: #ffd84a; font-style: normal; }
.yh-pops { position: absolute; inset: 0; }
.yh-pop { position: absolute; left: 50%; top: 38%; font-weight: 900; font-size: calc(64px * var(--s)); color: #ffd84a;
  -webkit-text-stroke: 3px #1b1b1b; paint-order: stroke fill; letter-spacing: 2px; white-space: nowrap;
  animation: yh-pop 0.9s ease-out forwards; }
.yh-pop.red { color: #ff5252; }
.yh-pop.still { animation: yh-fade 0.9s forwards; transform: translate(-50%, -50%); }
.yh-rush { position: absolute; inset: 0; opacity: 0;
  background: repeating-conic-gradient(from 0deg, rgba(255,255,255,0.55) 0deg 1.2deg, transparent 1.2deg 9deg);
  -webkit-mask: radial-gradient(circle, transparent 38%, #000 75%); mask: radial-gradient(circle, transparent 38%, #000 75%); }
.yh-scope { position: absolute; inset: 0; display: none; --cx: 50%; --cy: 50%; --angle: 0deg;
  --radius: min(33vh, 36vw);
  background: radial-gradient(circle at var(--cx) var(--cy), transparent var(--radius), #000 calc(var(--radius) + 3px)); }
.yh-scope.reaper { --cx: 38%; --cy: 38%; --angle: 45deg; }
.yh-scope::before, .yh-scope::after { content: ""; position: absolute; background: #000d;
  left: var(--cx); top: var(--cy); width: calc(2 * var(--radius)); height: 5px; transform-origin: center; }
.yh-scope::before { transform: translate(-50%, -50%) rotate(var(--angle)); }
.yh-scope::after { transform: translate(-50%, -50%) rotate(calc(var(--angle) + 90deg)); }
.yh-onboarding { position: absolute; left: 50%; bottom: 22%; transform: translateX(-50%);
  padding: 7px 14px; background: #151925e8; border: 1px solid #fff5; border-radius: 8px;
  text-align: center; font-weight: 700; max-width: 80%; }
.yh-onboarding[hidden] { display: none; }
.yh-slot.locked { opacity: 0.35; filter: grayscale(1); }
.yh-hp { position: absolute; left: 18px; bottom: 128px; width: 220px; display: none; }
.yh.touch .yh-speed { bottom:18px; } .yh.touch .yh-hp { bottom:62px; }
.yh-hp .bar { height: 16px; border-radius: 8px; background: rgba(0, 0, 0, 0.5); overflow: hidden; border: 2px solid #fff5; }
.yh-hp .fill { height: 100%; width: 100%; background: linear-gradient(90deg, #43a047, #9ccc65); transition: width 0.15s; }
.yh-hp.low .fill { background: linear-gradient(90deg, #e53935, #ff7043); }
.yh-hurt { position: absolute; inset: 0; opacity: 0; transition: opacity 0.35s;
  background: radial-gradient(circle, transparent 45%, rgba(229, 57, 53, 0.55) 100%); }
.yh-hurt.on { opacity: 1; transition: none; }
.yh-banner { position: absolute; left: 50%; top: 30%; transform: translate(-50%, -50%); font-weight: 900;
  font-size: calc(44px * var(--s)); color: #ff5252; -webkit-text-stroke: 3px #1b1b1b; paint-order: stroke fill;
  text-align: center; white-space: nowrap; display: none; }
.yh-level { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); font-weight: 800;
  font-size: calc(14px * var(--s)); background: rgba(20, 24, 34, 0.6); padding: 4px 12px; border-radius: 10px; }
.yh-stam { position: absolute; left: 18px; bottom: 90px; width: 160px; height: 8px; border-radius: 4px;
  background: rgba(0, 0, 0, 0.45); overflow: hidden; transition: opacity 0.3s; }
.yh-stam .fill { height: 100%; width: 100%; background: #4fc3f7; }
.yh-stam.winded .fill { background: #ff8a65; }
.yh-tip { position: absolute; left: 50%; top: 74%; transform: translateX(-50%); background: rgba(20, 24, 34, 0.85);
  border: 3px solid #ffd84a; border-radius: 14px; padding: 10px 18px; font-weight: 800;
  font-size: calc(18px * var(--s)); text-align: center; max-width: 80vw; display: none; }
.yh-tip em { color: #ffd84a; font-style: normal; letter-spacing: 1px; }
.yh-ammo { position: absolute; right: 18px; bottom: 66px; text-align: right; font-weight: 900;
  font-size: calc(30px * var(--s)); text-shadow: 0 0 4px #000; }
.yh-ammo small { font-size: 0.5em; opacity: 0.8; margin-left: 4px; }
.yh-ammo.empty { color: #ff5252; }
.yh-ammo-extra { font-size: 13px; font-weight: 800; color: #a6ffb5; margin-top: 2px; max-width: min(520px, 80vw); }
.yh-ammo .rl { display: none; height: 6px; width: 150px; margin-left: auto; margin-top: 4px; border-radius: 3px;
  background: rgba(0, 0, 0, 0.5); overflow: hidden; }
.yh-ammo .rl div { height: 100%; width: 0; background: #ffd84a; }
.yh-ammo.reloading .rl { display: block; }
.yh-click { position: absolute; left: 50%; top: 58%; transform: translateX(-50%); background: rgba(20, 24, 34, 0.8);
  padding: 12px 22px; border-radius: 16px; font-weight: 800; font-size: calc(22px * var(--s)); border: 3px solid #ffd84a; }
@keyframes yh-pop {
  0% { transform: translate(-50%, -50%) scale(0.3) rotate(var(--r)); opacity: 1; }
  20% { transform: translate(-50%, -50%) scale(1.25) rotate(var(--r)); }
  35% { transform: translate(-50%, -50%) scale(1) rotate(var(--r)); }
  80% { opacity: 1; }
  100% { transform: translate(-50%, -70%) scale(1) rotate(var(--r)); opacity: 0; }
}
@keyframes yh-fade { 0%, 75% { opacity: 1; } 100% { opacity: 0; } }
`;

const el = (cls: string, parent: HTMLElement, text = ""): HTMLDivElement => {
  const d = document.createElement("div");
  d.className = cls;
  if (text) d.textContent = text;
  parent.append(d);
  return d;
};

export class YeetHud {
  private readonly root: HTMLDivElement;
  /** ?debug label (the bot's state), made on first use. */
  private tag: HTMLDivElement | null = null;
  private readonly style: HTMLStyleElement;
  private readonly hit: HTMLDivElement;
  private readonly stars: HTMLDivElement;
  private readonly slots: HTMLDivElement[] = [];
  private readonly heat: HTMLDivElement;
  private readonly heatFill: HTMLDivElement;
  private readonly heatLbl: HTMLDivElement;
  private readonly speed: HTMLDivElement;
  private readonly feed: HTMLDivElement;
  private readonly pops: HTMLDivElement;
  private readonly rush: HTMLDivElement;
  private readonly click: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly scope: HTMLDivElement;
  private readonly cross: HTMLDivElement;
  private readonly hp: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpLabel: HTMLDivElement;
  private readonly onboarding: HTMLDivElement;
  private readonly hurt: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly level: HTMLDivElement;
  private hurtT = 0;
  private readonly stam: HTMLDivElement;
  private readonly stamFill: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private readonly ammo: HTMLDivElement;
  private readonly ammoText: HTMLDivElement;
  private readonly ammoBar: HTMLDivElement;
  private readonly ammoExtra: HTMLDivElement;
  private hitT = 0;
  private starT = 0;
  private popN = 0;
  private reduceMotion = false;

  constructor(host: HTMLElement, weaponNames: string[]) {
    this.style = document.createElement("style");
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.root = el("yh", host);
    this.rush = el("yh-rush", this.root);
    this.scope = el("yh-scope", this.root);
    this.hurt = el("yh-hurt", this.root);
    this.cross = el("yh-cross", this.root);
    this.banner = el("yh-banner", this.root);
    this.level = el("yh-level", this.root);
    this.hit = el("yh-hit", this.root);
    this.stars = el("yh-stars", this.root);
    for (let i = 0; i < 5; i++) {
      const s = document.createElement("span");
      s.textContent = "★";
      this.stars.append(s);
    }
    const slots = el("yh-slots", this.root);
    weaponNames.forEach((n, i) => {
      const s = el("yh-slot", slots);
      s.innerHTML = `<b>${(i + 1) % 10}</b>`;
      s.append(n);
      this.slots.push(s);
    });
    this.heat = el("yh-heat", this.root);
    this.heatLbl = el("lbl", this.heat, "HEAT");
    const bar = el("bar", this.heat);
    this.heatFill = el("fill", bar);
    this.speed = el("yh-speed", this.root);
    this.ammo = el("yh-ammo", this.root);
    this.ammoText = el("", this.ammo);
    this.ammoBar = el("", el("rl", this.ammo));
    this.ammoExtra = el("yh-ammo-extra", this.ammo);
    this.stam = el("yh-stam", this.root);
    this.stamFill = el("fill", this.stam);
    this.tip = el("yh-tip", this.root);
    this.tip.innerHTML = "Plant your feet to avoid getting blown off balance by <em>YEETPOWDER</em>";
    this.hp = el("yh-hp", this.root);
    this.hpFill = el("fill", el("bar", this.hp));
    this.hpLabel = el("label", this.hp);
    this.onboarding = el("yh-onboarding", this.root);
    this.onboarding.hidden = true;
    // playtest (tablet duel): the full list took too much screen, so it starts as a chip and H opens it
    this.hint = el("yh-hint", this.root);
    el("chip", this.hint, "H · controls");
    el("full", this.hint,
      "WASD move · Space jump · Left click fire (aim at the floor to launch!) · Right click aim / brace shield · Shift sprint · R reload · V use health pack · 0 shield + pistol · 1–9 or wheel switch weapons · F slash / hold move · C launch camera · Backspace respawn · Esc pause · H hide");
    this.feed = el("yh-feed", this.root);
    this.pops = el("yh-pops", this.root);
    this.click = el("yh-click", this.root, "Click to play");
  }

  /**
   * Touch controls are on: lay the HUD out around them and make the weapon slots tap targets. The HUD sits under the
   * touch layer (z 5 < 6), so the slots are lifted above it while this is on.
   */
  setTouch(onSlot: (i: number) => void): void {
    this.root.classList.add("touch");
    this.root.style.zIndex = "7";
    this.slots.forEach((s, i) =>
      s.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        onSlot(i);
      }),
    );
  }

  /** H: open or close the controls list. */
  toggleHint(): void {
    this.hint.classList.toggle("open");
  }

  /** A comic text pop in the middle of the screen. */
  pop(text: string, red = false): void {
    const p = el(`yh-pop${red ? " red" : ""}${this.reduceMotion ? " still" : ""}`, this.pops, text);
    this.popN++;
    p.style.setProperty("--r", `${(this.popN % 2 ? -1 : 1) * (4 + (this.popN % 3) * 3)}deg`);
    p.style.marginLeft = `${((this.popN % 5) - 2) * 30}px`;
    p.addEventListener("animationend", () => p.remove());
    while (this.pops.childElementCount > 4) this.pops.firstElementChild?.remove();
  }

  /** A kill feed line: "YOU <em>verb</em> who". */
  feedLine(verb: string, who: string): void {
    const d = el("", this.feed);
    d.innerHTML = `YOU <em>${verb}</em> `;
    d.append(who);
    d.addEventListener("animationend", () => d.remove());
    while (this.feed.childElementCount > 5) this.feed.firstElementChild?.remove();
  }

  hitMarker(): void {
    this.hitT = 0.12;
  }

  /** ?debug: a label at a screen point (x, y from -1 to 1, as Vector3.project gives), or hidden with null. */
  debugTag(text: string | null, x: number, y: number): void {
    if (!text) {
      if (this.tag) this.tag.style.display = "none";
      return;
    }
    if (!this.tag) this.tag = el("yh-debugtag", this.root);
    this.tag.style.display = "block";
    this.tag.textContent = text;
    this.tag.style.left = `${(x * 0.5 + 0.5) * 100}%`;
    this.tag.style.top = `${(0.5 - y * 0.5) * 100}%`;
  }

  /** The red edge flash of taking a hit. */
  hurtFlash(): void {
    this.hurtT = 0.12;
  }

  update(dt: number, s: HudState): void {
    this.reduceMotion = s.reduceMotion;
    this.hitT = Math.max(0, this.hitT - dt);
    this.hit.classList.toggle("on", this.hitT > 0);
    this.slots.forEach((el, i) => {
      el.classList.toggle("on", i === s.weapon);
      el.classList.toggle("locked", !s.owned[i]);
    });
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.hurt.classList.toggle("on", this.hurtT > 0);
    this.hp.style.display = s.hp === null ? "none" : "block";
    if (s.hp !== null) {
      const percent = Math.ceil(Math.min(1, Math.max(0, s.hp)) * 100);
      this.hpFill.style.width = `${percent}%`;
      const label = `${percent}% HP`;
      if (this.hpLabel.textContent !== label) this.hpLabel.textContent = label;
      this.hp.classList.toggle("low", s.hp <= 0.5);
    }
    const ammoHtml = s.reload > 0 ? "RELOADING" : `${s.ammo}<small>/ ${s.magSize}</small>`;
    if (this.ammoText.innerHTML !== ammoHtml) this.ammoText.innerHTML = ammoHtml;
    this.ammo.classList.toggle("reloading", s.reload > 0);
    this.ammo.classList.toggle("empty", s.ammo === 0 && s.reload === 0);
    this.ammoBar.style.width = `${Math.round((1 - s.reload) * 100)}%`;
    if (this.ammoExtra.textContent !== (s.extra ?? "")) this.ammoExtra.textContent = s.extra ?? "";
    this.stamFill.style.width = `${Math.round(s.stamina * 100)}%`;
    this.stam.classList.toggle("winded", s.winded);
    this.stam.style.opacity = s.stamina >= 0.999 && !s.winded ? "0" : "1";
    this.tip.style.display = s.tumbling && s.tipsEnabled ? "block" : "none";
    this.onboarding.hidden = !s.tips || !s.locked || !!s.scoped || s.tumbling;
    if (this.onboarding.textContent !== s.tips) this.onboarding.textContent = s.tips;
    this.banner.style.display = s.banner ? "block" : "none";
    if (this.banner.textContent !== s.banner) this.banner.textContent = s.banner;
    const lvl = s.kos === null ? s.level : `${s.level} · Dummies knocked out: ${s.kos}`;
    if (this.level.textContent !== lvl) this.level.textContent = lvl;
    this.heat.style.display = s.showHeat ? "block" : "none";
    this.heatFill.style.width = `${Math.round(s.heat * 100)}%`;
    this.heat.classList.toggle("hot", s.overheated);
    this.heatLbl.textContent = s.overheated ? "OVERYEATED: cooling down" : "COPTER YEAT";
    this.speed.textContent = `${s.speed.toFixed(1)} yeters per second`;
    this.rush.style.opacity = s.reduceMotion ? "0" : String(Math.min(0.85, s.rush));
    this.click.style.display = s.locked || s.autoplay ? "none" : "block";
    this.scope.style.display = s.scoped ? "block" : "none";
    this.scope.classList.toggle("reaper", s.scoped === "reaper");
    this.cross.style.display = s.scoped ? "none" : "block";
    this.stars.style.display = s.stunned ? "block" : "none";
    if (s.stunned) {
      this.starT += dt;
      [...this.stars.children].forEach((c, i) => {
        const a = this.starT * 6 + (i / 5) * Math.PI * 2;
        (c as HTMLElement).style.left = `${Math.cos(a) * 48}px`;
        (c as HTMLElement).style.top = `${Math.sin(a) * 20 - 30}px`;
      });
    }
  }

  /** Hide the HUD for the level overview used during art/layout review. */
  setVisible(visible: boolean): void { this.root.style.visibility = visible ? "visible" : "hidden"; }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
