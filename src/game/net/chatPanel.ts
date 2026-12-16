// ---------------------------------------------------------------------------
// chatPanel.ts
// Purpose : The in-game chat on a player's screen: a short feed of recent lines in the corner, a box that opens with
//           Enter (or a tap on phones), and the on/off preference. It draws and sends; the rules (filtering, limits,
//           who may talk) are the room's (Room.say) and chatFilter.ts.
// Usage   : const chat = new ChatPanel({ send, canChat }); chat.onOpen = () => unlockMouse(); chat.receive(msg);
//           chat.note("Slow down."); chat.dispose()
// Notes   : Plain DOM over the game (like idleBanner.ts); every piece of text goes in through textContent, never as
//           HTML. While the box is open its keys stop at the box, so typing "wasd" does not move you; keyups still
//           pass, so a key held when it opened is released. Lines arrive filtered and are filtered again here.
//           Debug: ?debug logs each line under the "chat" channel.
// Authored: Written with Claude
// ---------------------------------------------------------------------------
import { Log } from "../../core/log";
import { CHAT, incomingChat } from "../../net/chatFilter";
import { ChatMutes } from "../../net/chatMutes";
import type { OnlineMenu } from "../../shell/host";

const PREF = "yeet.chat";
/** Chat is on unless this player turned it off (the pause menu). */
export function chatEnabled(): boolean {
  try { return localStorage.getItem(PREF) !== "off"; } catch { return true; }
}
export function setChatEnabled(on: boolean): void {
  try { localStorage.setItem(PREF, on ? "on" : "off"); } catch { /* private browsing: lasts until reload */ }
}

export const CHAT_UI = {
  /** Lines kept on screen. */
  feedLines: 6,
  /** A line fades out this long after it arrives (all show while typing). */
  lineLife: 10_000,
} as const;

export interface ChatHooks {
  /** Sends the typed text to the room. */
  send(text: string): void;
  /** Seated, online, and in play (not behind a menu): false ignores the open key and hides the box. */
  canChat(): boolean;
  /** Show the feed? Defaults to canChat. A spectator reads but cannot write: canRead true, canChat false. */
  canRead?(): boolean;
  /** This player's own seat (-1 for a spectator): you cannot mute yourself. */
  mySlot?(): number;
}

const css = (el: HTMLElement, style: Partial<CSSStyleDeclaration>) => { Object.assign(el.style, style); return el; };

export class ChatPanel {
  /** Typing starts (the game frees the mouse) and ends (it takes it back). Set by the world. */
  onOpen: () => void = () => {};
  onClose: () => void = () => {};

  private readonly root = document.createElement("div");
  private readonly feed = document.createElement("div");
  private readonly input = document.createElement("input");
  private readonly chip = document.createElement("button");
  private readonly lines: { el: HTMLElement; at: number; slot: number }[] = [];
  private readonly mutes = new ChatMutes();
  private typingNow = false;
  private enabled = chatEnabled();
  private readonly timer: number;

  constructor(private readonly hooks: ChatHooks, touch = window.matchMedia?.("(pointer: coarse)").matches ?? false) {
    css(this.root, { position: "fixed", left: "12px", bottom: "calc(128px + env(safe-area-inset-bottom, 0px))", width: "min(420px, 60vw)", zIndex: "35", display: "none",
      font: "600 clamp(12px, 1.6vw, 16px) system-ui, sans-serif", color: "#f3ead8", pointerEvents: "none" });
    this.feed.setAttribute("role", "log");
    this.feed.setAttribute("aria-live", "polite");
    css(this.feed, { display: "flex", flexDirection: "column", gap: "2px", textShadow: "0 1px 2px #000" });
    this.input.type = "text"; this.input.maxLength = CHAT.maxLength; this.input.autocomplete = "off";
    this.input.setAttribute("aria-label", "Chat message"); this.input.spellcheck = false;
    css(this.input, { display: "none", width: "100%", boxSizing: "border-box", marginTop: "4px", padding: "6px 8px",
      background: "rgba(20,20,22,0.9)", color: "#f3ead8", border: "2px solid #f3ead8", font: "inherit", pointerEvents: "auto" });
    this.chip.type = "button"; this.chip.textContent = "Chat";
    css(this.chip, { display: touch ? "inline-block" : "none", marginTop: "4px", padding: "4px 12px", background: "rgba(20,20,22,0.8)",
      color: "#f3ead8", border: "2px solid #f3ead8", font: "inherit", pointerEvents: "auto" });
    this.chip.addEventListener("click", () => this.open());
    this.input.addEventListener("keydown", this.onInputKey);
    this.input.addEventListener("keypress", (e) => e.stopPropagation());
    this.root.append(this.feed, this.input, this.chip);
    document.body.append(this.root);
    window.addEventListener("keydown", this.onKey);
    this.timer = window.setInterval(() => this.refresh(), 500);
  }

  get typing(): boolean { return this.typingNow; }
  /** The pause menu's Chat on/off. */
  get on(): boolean { return this.enabled; }
  setOn(on: boolean): void {
    this.enabled = on; setChatEnabled(on);
    if (!on) this.close(false);
    this.refresh();
  }

  /** A line from the room (already filtered by the host; checked again here). Muted seats are dropped. */
  receive(m: unknown): void {
    const line = incomingChat(m);
    if (!line || !this.enabled || this.mutes.has(line.slot)) return;
    Log.debug("chat", `${line.name}: ${line.text}`);
    this.add(line.text, line.name, line.slot);
  }

  /** Each snapshot: a seat that emptied loses its mute. */
  seats(present: readonly boolean[]): void { this.mutes.forgetAbsent(present); }

  /** Mute a player: their lines vanish now and stay away. Unmuting is in the pause menu (see menu()). */
  mute(slot: number, name: string): void {
    if (slot === this.hooks.mySlot?.() || this.mutes.has(slot)) return;
    this.mutes.mute(slot, name);
    for (const l of this.lines.filter((x) => x.slot === slot)) l.el.remove();
    this.lines.splice(0, this.lines.length, ...this.lines.filter((x) => x.slot !== slot));
    this.note(`Muted ${name}. Unmute them in the pause menu.`);
  }

  /** The pause menu's chat controls: on/off and the muted players with a way to unmute each. */
  menu(): NonNullable<OnlineMenu["chat"]> {
    return {
      on: this.enabled, toggle: () => this.setOn(!this.enabled),
      muted: this.mutes.list().map(({ slot, name }) => ({ name, unmute: () => this.mutes.unmute(slot) })),
    };
  }

  /** A word from the room to this player alone ("Slow down."). */
  note(text: unknown): void {
    if (typeof text !== "string" || !this.enabled) return;
    this.add(text.slice(0, 80), null, -1);
  }

  open(): void {
    if (this.typingNow || !this.enabled || !this.hooks.canChat()) return;
    this.typingNow = true; // before the mouse is freed, so the game does not take that for Esc and pause
    this.input.style.display = "block"; this.chip.style.display = "none";
    this.onOpen();
    this.input.value = "";
    this.input.focus();
    this.refresh();
  }

  close(send: boolean): void {
    if (!this.typingNow) return;
    const text = this.input.value;
    this.typingNow = false;
    this.input.style.display = "none"; this.input.blur();
    this.chip.style.display = window.matchMedia?.("(pointer: coarse)").matches ? "inline-block" : "none";
    if (send && text.trim()) this.hooks.send(text);
    this.onClose();
    this.refresh();
  }

  dispose(): void {
    window.clearInterval(this.timer);
    window.removeEventListener("keydown", this.onKey);
    this.root.remove();
  }

  private add(text: string, name: string | null, slot: number): void {
    const el = document.createElement("div");
    css(el, { padding: "2px 8px", background: "rgba(20,20,22,0.62)", wordBreak: "break-word", opacity: name ? "1" : "0.75" });
    if (name) {
      const who = document.createElement("b"); who.textContent = `${name}: `;
      // a click mutes (needs a free mouse: while typing, in menus, and for spectators)
      if (slot !== this.hooks.mySlot?.()) {
        who.title = "Click to mute"; who.setAttribute("role", "button");
        css(who, { cursor: "pointer", pointerEvents: "auto", textDecoration: "underline dotted" });
        who.addEventListener("click", () => this.mute(slot, name));
      }
      el.append(who, document.createTextNode(text));
    } else {
      el.style.fontStyle = "italic"; el.textContent = text;
    }
    this.feed.append(el);
    this.lines.push({ el, at: performance.now(), slot });
    while (this.lines.length > CHAT_UI.feedLines) this.lines.shift()?.el.remove();
    this.refresh();
  }

  private refresh(): void {
    const show = this.enabled && (this.hooks.canRead?.() ?? this.hooks.canChat());
    this.root.style.display = show || this.typingNow ? "block" : "none";
    const now = performance.now();
    for (const l of this.lines) l.el.style.display = this.typingNow || now - l.at < CHAT_UI.lineLife ? "block" : "none";
  }

  /** Enter opens the box, unless something else is being typed in or a menu is up. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.typingNow || e.code !== "Enter" || e.repeat) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable)) return;
    if (!this.enabled || !this.hooks.canChat()) return;
    e.preventDefault();
    this.open();
  };

  private readonly onInputKey = (e: KeyboardEvent): void => {
    e.stopPropagation(); // typing must not drive the game or the menus behind it
    if (e.code === "Enter" || e.key === "Enter") { e.preventDefault(); this.close(true); }
    else if (e.code === "Escape") { e.preventDefault(); this.close(false); }
  };
}
