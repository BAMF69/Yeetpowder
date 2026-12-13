import { shell } from "../../shell/app";
import type { RoomVoice } from "./roomVoice";

const MOUSE_BACK = 3; // Mouse 4, the Back thumb button
const TALK_LABEL = "Hold to talk (T / Mouse 4)";

export class RoomVoiceControls {
  readonly button = document.createElement("button");
  private readonly panel = document.createElement("section");
  private readonly toggle = document.createElement("button");
  private readonly talk = document.createElement("button");
  private readonly play = document.createElement("button");
  private readonly status = document.createElement("div");
  private readonly players = document.createElement("div");
  private readonly entries = new Map<string, { label: HTMLElement; mute: HTMLButtonElement }>();
  private readonly events = new AbortController();
  private readonly unsubscribe: () => void;
  private open = false;
  private keyHeld: string | null = null;
  private pointer: number | null = null;
  private mouseHeld = false;
  private suppressBackClick = false;

  constructor(private readonly voice: RoomVoice, root: HTMLElement, private readonly playerName: (slot: number) => string) {
    this.button.setAttribute("aria-controls", "room-voice");
    this.panel.id = "room-voice";
    this.panel.className = "yd-panel yd-voice";
    this.panel.setAttribute("aria-label", "Room voice chat");
    const help = document.createElement("p");
    help.className = "yd-note";
    help.textContent = "Direct voice connections can share your IP address with other players.";
    this.status.setAttribute("role", "status");
    this.talk.className = "yd-voice-talk";
    this.play.textContent = "Play room audio";
    this.play.onclick = () => voice.resumePlayback();
    this.panel.append(help, this.toggle, this.talk, this.play, this.status, this.players);
    root.append(this.panel);

    this.button.onclick = () => {
      this.open = !this.open;
      if (!this.open) this.release();
      this.render();
    };
    this.toggle.onclick = () => {
      if (voice.pending || voice.enabled) voice.disable();
      else void voice.enable();
    };
    this.talk.onpointerdown = (event) => {
      if (event.button !== 0 || !voice.enabled || this.pointer !== null) return;
      this.talk.setPointerCapture(event.pointerId);
      this.pointer = event.pointerId;
      voice.setTalking(true);
    };
    const releasePointer = (event: PointerEvent) => {
      if (event.pointerId !== this.pointer) return;
      this.pointer = null;
      this.updateTalking();
    };
    this.talk.onpointerup = releasePointer;
    this.talk.onpointercancel = releasePointer;
    this.talk.onlostpointercapture = releasePointer;

    const { signal } = this.events;
    const mouseEvents = { signal, capture: true };
    window.addEventListener("mousedown", (event) => {
      if (event.button !== MOUSE_BACK) return;
      this.suppressBackClick = !!(voice.enabled && shell.top?.gameplay);
      if (!this.suppressBackClick) return;
      event.preventDefault();
      this.mouseHeld = true;
      this.updateTalking();
    }, mouseEvents);
    window.addEventListener("mouseup", (event) => {
      if (event.button !== MOUSE_BACK || !this.suppressBackClick) return;
      event.preventDefault();
      this.mouseHeld = false;
      this.updateTalking();
    }, mouseEvents);
    window.addEventListener("auxclick", (event) => {
      if (event.button !== MOUSE_BACK || !this.suppressBackClick) return;
      event.preventDefault();
      this.suppressBackClick = false;
    }, mouseEvents);
    window.addEventListener("keydown", (event) => {
      if (!voice.enabled || this.keyHeld !== null || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))) return;
      const talkButton = event.target === this.talk && (event.code === "Space" || event.code === "Enter");
      if (!talkButton && (event.code !== "KeyT" || !shell.top?.gameplay)) return;
      event.preventDefault();
      this.keyHeld = event.code;
      voice.setTalking(true);
    }, { signal });
    window.addEventListener("keyup", (event) => {
      if (this.keyHeld !== event.code) return;
      this.keyHeld = null;
      this.updateTalking();
    }, { signal });
    window.addEventListener("blur", () => this.release(), { signal });
    window.addEventListener("pagehide", () => voice.disable(), { signal });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.release();
    }, { signal });

    this.unsubscribe = voice.subscribe(() => this.render());
  }

  release(): void {
    this.keyHeld = null;
    this.pointer = null;
    this.mouseHeld = false;
    this.updateTalking();
  }

  private updateTalking(): void {
    this.voice.setTalking(this.mouseHeld || this.keyHeld !== null || this.pointer !== null);
  }

  dispose(): void {
    this.release();
    this.unsubscribe();
    this.events.abort();
    this.panel.remove();
  }

  render(): void {
    const voice = this.voice;
    if (!voice.available) this.open = false;
    if (!voice.enabled) this.release();
    const others = voice.enabled ? voice.others : [];
    const speakers = others.filter(({ id }) => voice.isSpeaking(id));
    this.button.hidden = !voice.available;
    this.button.setAttribute("aria-expanded", String(this.open));
    this.button.textContent = voice.talking ? "Voice · Mic live" : speakers.length ? "Voice · Speaking" : voice.enabled ? "Voice · On" : "Voice";
    this.button.classList.toggle("on", this.open || voice.talking || speakers.length > 0);
    this.panel.hidden = !this.open;
    this.toggle.textContent = voice.pending ? "Cancel microphone request" : voice.enabled ? "Turn voice off" : "Enable voice";
    this.talk.hidden = !voice.enabled;
    this.play.hidden = !voice.playbackBlocked;
    this.talk.textContent = voice.talking ? "Mic live" : TALK_LABEL;
    this.talk.classList.toggle("on", voice.talking);
    const status = voice.notice || (voice.pending ? "Waiting for microphone permission…" :
      voice.enabled && !others.length ? "Waiting for others to enable voice." :
      voice.enabled && !voice.connected ? "Connecting to room voice…" : "");
    if (this.status.textContent !== status) this.status.textContent = status;

    const ids = new Set(others.map(({ id }) => id));
    for (const [id, entry] of this.entries) {
      if (ids.has(id)) continue;
      entry.label.parentElement?.remove();
      this.entries.delete(id);
    }
    for (const { id, slot } of others) {
      let entry = this.entries.get(id);
      if (!entry) {
        const row = document.createElement("div");
        const label = document.createElement("span");
        const mute = document.createElement("button");
        mute.onclick = () => voice.toggleMute(id);
        row.append(label, mute);
        this.players.append(row);
        entry = { label, mute };
        this.entries.set(id, entry);
      }
      const name = this.playerName(slot);
      const muted = voice.isMuted(id);
      entry.label.textContent = voice.isSpeaking(id) ? `${name} · Speaking` : name;
      entry.mute.textContent = muted ? "Unmute" : "Mute";
      entry.mute.setAttribute("aria-label", `${muted ? "Unmute" : "Mute"} ${name}`);
    }
  }
}
