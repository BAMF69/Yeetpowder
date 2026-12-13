import { glyphName, glyphSet, promptBinding } from "../../core/bindings";
import { shell } from "../../shell/app";
import { glyphText } from "../../shell/ui";
import type { RoomVoice } from "./roomVoice";

export class RoomVoiceControls {
  readonly button = document.createElement("button");
  private readonly panel = document.createElement("section");
  private readonly overlay = document.createElement("div");
  private readonly toggle = document.createElement("button");
  private readonly talk = document.createElement("button");
  private readonly play = document.createElement("button");
  private readonly status = document.createElement("div");
  private readonly roomLine = document.createElement("p");
  private readonly indicator = document.createElement("div");
  private readonly players = document.createElement("div");
  private readonly entries = new Map<string, { label: HTMLElement; mute: HTMLButtonElement }>();
  private readonly events = new AbortController();
  private readonly unsubscribe: () => void;
  private open = false;
  private buttonKey: string | null = null;
  private boundHeld = false;
  private boundWasDown = false;
  private pointer: number | null = null;
  private mouseHeld: number | null = null;
  private suppressThumbClick: number | null = null;

  constructor(private readonly voice: RoomVoice, private readonly roomCode: () => string, private readonly playerName: (slot: number) => string) {
    this.button.setAttribute("aria-controls", "room-voice");
    this.panel.id = "room-voice";
    this.panel.className = "yd-panel yd-voice";
    this.panel.setAttribute("aria-label", "Room voice chat");
    const help = document.createElement("p");
    help.className = "yd-note";
    help.textContent = "Direct voice connections can share your IP address with other players.";
    this.status.setAttribute("role", "status");
    this.roomLine.className = "yd-note";
    this.talk.className = "yd-voice-talk";
    this.play.textContent = "Play room audio";
    this.play.onclick = () => voice.resumePlayback();
    const close = document.createElement("button");
    close.textContent = "Close";
    close.onclick = () => {
      this.hide();
      this.button.focus();
    };
    this.panel.append(this.roomLine, help, this.toggle, this.talk, this.play, this.status, this.players, close);
    this.overlay.className = "yd yd-voice-overlay";
    this.overlay.append(this.panel);
    document.body.append(this.overlay);
    this.indicator.className = "yd-voice-live";
    this.indicator.setAttribute("role", "status");
    this.indicator.hidden = true;
    this.indicator.textContent = shell.i18n.t("room.micLive");
    document.body.append(this.indicator);

    this.button.onclick = () => this.open ? this.hide() : this.show();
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
      if (event.button === this.suppressThumbClick) this.suppressThumbClick = null;
      const button = shell.settings.input.voice_mouse_button;
      if (!button || event.button !== button || !voice.enabled || !shell.top?.gameplay) return;
      event.preventDefault();
      this.suppressThumbClick = this.mouseHeld = button;
      this.updateTalking();
    }, mouseEvents);
    window.addEventListener("mouseup", (event) => {
      if (event.button !== this.suppressThumbClick) return;
      event.preventDefault();
      this.mouseHeld = null;
      this.updateTalking();
    }, mouseEvents);
    window.addEventListener("auxclick", (event) => {
      if (event.button !== this.suppressThumbClick) return;
      event.preventDefault();
      this.suppressThumbClick = null;
    }, mouseEvents);
    this.talk.addEventListener("keydown", (event) => {
      if (event.code !== "Space" && event.code !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      if (!voice.enabled || event.repeat) return;
      this.buttonKey = event.code;
      this.updateTalking();
    }, { signal });
    window.addEventListener("keyup", (event) => {
      if (this.buttonKey !== event.code) return;
      this.buttonKey = null;
      this.updateTalking();
    }, { signal });
    this.talk.addEventListener("blur", () => {
      this.buttonKey = null;
      this.updateTalking();
    }, { signal });
    window.addEventListener("blur", () => this.release(), { signal });
    window.addEventListener("pagehide", () => voice.disable(), { signal });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.release();
    }, { signal });

    this.unsubscribe = voice.subscribe(() => this.render());
  }

  get available(): boolean { return this.voice.available; }

  show(): void {
    if (!this.available) return;
    this.open = true;
    this.render();
    this.toggle.focus();
  }

  hide(): void {
    this.open = false;
    this.release();
    this.render();
  }

  syncInput(inMatch: boolean): void {
    const down = shell.input.isDown("push_to_talk");
    const eligible = inMatch && this.voice.enabled && !!shell.top?.gameplay && !document.hidden &&
      !document.activeElement?.closest("input, textarea, select, [contenteditable]");
    if (!eligible || !down) this.boundHeld = false;
    else if (!this.boundWasDown) this.boundHeld = true;
    this.boundWasDown = down;
    this.updateTalking();
  }

  release(): void {
    this.buttonKey = this.pointer = this.mouseHeld = null;
    this.boundHeld = false;
    this.boundWasDown = shell.input.isDown("push_to_talk");
    this.updateTalking();
  }

  private updateTalking(): void {
    this.voice.setTalking(this.boundHeld || this.mouseHeld !== null || this.buttonKey !== null || this.pointer !== null);
  }

  dispose(): void {
    this.release();
    this.unsubscribe();
    this.events.abort();
    this.overlay.remove();
    this.indicator.remove();
  }

  render(): void {
    const voice = this.voice;
    if (!voice.available) this.open = false;
    if (!voice.enabled) this.release();
    const others = voice.enabled ? voice.others : [];
    const speakers = others.filter(({ id }) => voice.isSpeaking(id));
    this.roomLine.textContent = "Voice room " + this.roomCode();
    this.button.hidden = !voice.available;
    this.button.setAttribute("aria-expanded", String(this.open));
    const title = shell.i18n.t("room.voiceChat");
    this.button.textContent = speakers.length ? title + " · Speaking" : voice.enabled ? title + " · On" : title;
    this.indicator.hidden = !voice.talking;
    this.button.classList.toggle("on", this.open || voice.talking || speakers.length > 0);
    this.panel.hidden = !this.open;
    this.toggle.textContent = voice.pending ? "Cancel microphone request" : voice.enabled ? "Turn voice off" : "Enable voice";
    this.talk.hidden = !voice.enabled;
    this.play.hidden = !voice.playbackBlocked;
    const set = glyphSet(shell.settings.input.glyphs, shell.input.lastDevice);
    const bindings = shell.settings.input.bindings;
    const binding = promptBinding(bindings, "push_to_talk", set) || promptBinding(bindings, "push_to_talk", "keyboard");
    const mouse = shell.settings.input.voice_mouse_button;
    const shortcuts = [binding ? glyphText(shell.i18n, glyphName(set, binding)) : "",
      mouse ? shell.i18n.t("controls.mouse_button", { n: mouse + 1 }) : ""].filter(Boolean).join(" / ");
    this.talk.textContent = voice.talking ? shell.i18n.t("room.micLive") : shortcuts ? "Hold to talk (" + shortcuts + ")" : "Hold to talk";
    this.talk.classList.toggle("on", voice.talking);
    const status = voice.notice || (voice.pending ? "Waiting for microphone permission…" :
      voice.enabled && !voice.rosterConfirmed ?
        (voice.rosterDelayed ? "The room hasn’t confirmed your voice connection. Retrying…" : "Joining the room’s voice channel…") :
      voice.enabled && !others.length ? "Waiting for others to enable voice." :
      voice.enabled && !voice.connected ?
        (voice.signalingReady ? "Connecting to room voice…" : "Reconnecting to the voice signaling service…") : "");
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
