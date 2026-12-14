import type { MediaConnection, Peer } from "peerjs";

import type { VoiceMember } from "../../net/voiceProtocol";

const MEDIA_TAG = "yeetpowder-room-voice-v1";
const CALL_RETRY_MS = 4000;
const CALL_TIMEOUT_MS = 12000;
const ROSTER_RETRY_MS = 2500;
const SIGNAL_RETRY_MS = 5000;

interface VoiceCall {
  call: MediaConnection;
  started: number;
  audio?: HTMLAudioElement;
  receiver?: RTCRtpReceiver;
  playbackBlocked?: boolean;
  speaking: boolean;
}

/** The room authority supplies the roster. Audio runs on separate WebRTC media connections. */
export class RoomVoice {
  available = false;
  pending = false;
  talking = false;
  notice = "";
  private stream: MediaStream | null = null;
  private peer: Peer | null = null;
  private request = 0;
  private optInAt = 0;
  private nextOptIn = 0;
  private nextReconnect = 0;
  private localId = "";
  private lastStatus = "";
  private interval = 0;
  private readonly listeners = new Set<() => void>();
  private readonly calls = new Map<string, VoiceCall>();
  private readonly retryAfter = new Map<string, number>();
  private readonly muted = new Set<string>();
  private roster: VoiceMember[] = [];

  /** peerSource null: the link's peer is made later (after the relay check, peerRelay.ts) and handed over by attach(). */
  constructor(private readonly peerSource: Peer | (() => Peer) | null, private readonly announce: (enabled: boolean) => void) {
    if (peerSource && typeof peerSource !== "function") this.attachPeer(peerSource);
  }

  /** The link's own peer, once it exists (shared with the game data link; never destroyed by voice). */
  attach(peer: Peer): void {
    if (!this.peer) this.attachPeer(peer);
  }

  private attachPeer(peer: Peer): void {
    this.peer = peer;
    this.localId = peer.id ?? "";
    peer.on("call", this.onCall);
    peer.on("open", this.onOpen);
    if (typeof this.peerSource === "function") {
      peer.on("error", (error) => {
        if (this.peer === peer && !peer.open && error.type !== "peer-unavailable") {
          this.disable("Couldn’t connect to the voice service. Try again.");
        }
      });
    }
  }

  private detachPeer(): void {
    const peer = this.peer;
    this.peer = null;
    peer?.off("call", this.onCall);
    peer?.off("open", this.onOpen);
    this.localId = "";
    if (typeof this.peerSource === "function") peer?.destroy();
  }

  get enabled(): boolean { return this.stream !== null; }
  get rosterConfirmed(): boolean { return !!this.localId && this.roster.some(({ id }) => id === this.localId); }
  get rosterDelayed(): boolean { return !this.rosterConfirmed && performance.now() - this.optInAt >= ROSTER_RETRY_MS * 2; }
  get signalingReady(): boolean { return this.peer?.open === true; }
  get others(): VoiceMember[] { return this.roster.filter(({ id }) => id !== this.localId); }
  get connected(): boolean { return this.others.some(({ id }) => !!this.calls.get(id)?.audio); }
  get playbackBlocked(): boolean { return Array.from(this.calls.values()).some((link) => link.playbackBlocked); }
  isMuted(id: string): boolean { return this.muted.has(id); }
  isSpeaking(id: string): boolean { return this.calls.get(id)?.speaking === true && !this.isMuted(id); }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    listener();
    return () => { this.listeners.delete(listener); };
  }

  setAvailable(available: boolean): void {
    if (this.available === available) return;
    this.available = available;
    if (available) this.changed();
    else {
      this.roster = [];
      this.muted.clear();
      this.disable();
    }
  }

  setRoster(members: VoiceMember[]): void {
    if (!this.available || !this.enabled) return;
    this.roster = members;
    const current = new Set(members.map(({ id }) => id));
    for (const id of this.calls.keys()) if (!current.has(id)) this.drop(id);
    for (const id of this.retryAfter.keys()) if (!current.has(id)) this.retryAfter.delete(id);
    for (const id of this.muted) if (!current.has(id)) this.muted.delete(id);
    this.connect();
    this.changed();
  }

  async enable(): Promise<void> {
    if (!this.available || this.pending || this.enabled) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.notice = "Voice needs microphone access on HTTPS or localhost.";
      this.changed();
      return;
    }
    const request = ++this.request;
    this.pending = true;
    this.notice = "";
    this.changed();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const tracks = stream.getAudioTracks();
      for (const track of tracks) track.enabled = false;
      if (this.request !== request) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      if (!tracks.some((track) => track.readyState === "live")) throw new Error("No live microphone");
      this.stream = stream;
      if (!this.peer && typeof this.peerSource === "function") this.attachPeer(this.peerSource());
      this.pending = false;
      for (const track of tracks) track.addEventListener("ended", () => {
        if (this.stream === stream) this.disable("Microphone disconnected.");
      }, { once: true });
      this.interval = window.setInterval(() => this.update(), 120);
      this.optInAt = performance.now();
      this.nextOptIn = this.nextReconnect = 0;
      this.registerVoice(this.optInAt);
      this.connect();
      this.changed();
    } catch {
      if (this.request === request) this.disable("Couldn’t open the microphone. Check browser permissions and try again.");
    }
  }

  disable(notice = ""): void {
    const wasEnabled = this.enabled;
    this.request++;
    this.talking = this.pending = false;
    window.clearInterval(this.interval);
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.roster = [];
    for (const id of this.calls.keys()) this.drop(id);
    this.retryAfter.clear();
    this.notice = notice;
    if (wasEnabled) this.announce(false);
    if (typeof this.peerSource === "function") this.detachPeer();
    this.changed();
  }

  setTalking(talking: boolean): void {
    if (!this.stream || this.talking === talking) return;
    this.talking = talking;
    for (const track of this.stream.getAudioTracks()) track.enabled = talking;
    this.changed();
  }

  toggleMute(id: string): void {
    if (this.muted.has(id)) this.muted.delete(id);
    else this.muted.add(id);
    const audio = this.calls.get(id)?.audio;
    if (audio) audio.muted = this.isMuted(id);
    this.changed();
  }

  resumePlayback(): void {
    for (const [id, link] of this.calls) if (link.playbackBlocked) this.play(id, link);
  }

  close(): void {
    this.setAvailable(false);
    this.detachPeer();
    this.listeners.clear();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private readonly onOpen = (): void => {
    this.localId = this.peer?.id ?? this.localId;
    if (!this.enabled) return;
    const now = performance.now();
    this.nextOptIn = 0;
    this.registerVoice(now);
    this.connect();
    this.changed();
  };

  private registerVoice(now: number): void {
    const peer = this.peer;
    if (!peer) return;
    if (peer.id) this.localId = peer.id;
    if (peer.disconnected && !peer.destroyed && now >= this.nextReconnect) {
      this.nextReconnect = now + SIGNAL_RETRY_MS;
      peer.reconnect();
    }
    // A browser-hosted room confirms opt-in over the existing game channel even if PeerJS signaling dropped.
    const canRegister = this.localId && (typeof this.peerSource !== "function" || peer.open);
    if (canRegister && !this.rosterConfirmed && now >= this.nextOptIn) {
      this.nextOptIn = now + ROSTER_RETRY_MS;
      this.announce(true);
    }
  }

  private connect(): void {
    const peer = this.peer;
    if (!this.stream || !peer?.open || peer.disconnected) return;
    if (!this.roster.some(({ id }) => id === peer.id)) return;
    const now = performance.now();
    for (const { id } of this.others) {
      if (peer.id >= id || this.calls.has(id) || now < (this.retryAfter.get(id) ?? 0)) continue;
      const call = peer.call(id, this.stream, { metadata: MEDIA_TAG });
      if (call) this.watch(call);
    }
  }

  private readonly onCall = (call: MediaConnection): void => {
    const peer = this.peer;
    if (!this.stream || !peer || call.metadata !== MEDIA_TAG || call.peer >= peer.id ||
      !this.roster.some(({ id }) => id === peer.id) || !this.others.some(({ id }) => id === call.peer)) {
      call.close();
      return;
    }
    this.drop(call.peer);
    this.watch(call);
    call.answer(this.stream);
  };

  private watch(call: MediaConnection): void {
    const id = call.peer;
    const link: VoiceCall = { call, started: performance.now(), speaking: false };
    this.calls.set(id, link);
    call.on("stream", (stream) => {
      const track = stream.getAudioTracks()[0];
      if (this.calls.get(id) !== link || link.audio || !track) return;
      // Play WebRTC media directly. Chromium can deliver silence to a Web Audio source without a playing element.
      const audio = document.createElement("audio");
      audio.hidden = true;
      audio.dataset.roomVoice = "";
      audio.muted = this.isMuted(id);
      audio.srcObject = new MediaStream([track]);
      link.audio = audio;
      link.receiver = call.peerConnection.getReceivers().find((receiver) => receiver.track === track);
      document.body.append(audio);
      this.play(id, link);
      this.changed();
    });
    const ended = () => {
      if (this.calls.get(id) !== link) return;
      this.drop(id);
      this.changed();
    };
    call.on("close", ended);
    call.on("error", ended);
  }

  private play(id: string, link: VoiceCall): void {
    void link.audio?.play().then(() => {
      if (this.calls.get(id) !== link) return;
      link.playbackBlocked = false;
      this.changed();
    }).catch(() => {
      if (this.calls.get(id) !== link) return;
      link.playbackBlocked = true;
      this.changed();
    });
  }

  private drop(id: string): void {
    const link = this.calls.get(id);
    if (!link) return;
    this.calls.delete(id);
    this.retryAfter.set(id, link.started + CALL_RETRY_MS);
    if (link.audio) {
      link.audio.pause();
      link.audio.srcObject = null;
      link.audio.remove();
    }
    link.call.close();
  }

  private update(): void {
    let changed = false;
    const now = performance.now();
    this.registerVoice(now);
    for (const [id, link] of this.calls) {
      const state = link.call.peerConnection?.connectionState;
      if (state === "failed" || state === "closed" || (!link.audio && now - link.started > CALL_TIMEOUT_MS)) {
        this.drop(id);
        changed = true;
        continue;
      }
      const threshold = link.speaking ? 0.008 : 0.016;
      const speaking = link.receiver?.getSynchronizationSources?.()
        .some((source) => now - source.timestamp < 600 && (source.audioLevel ?? 0) > threshold) ?? false;
      if (speaking !== link.speaking) {
        link.speaking = speaking;
        changed = true;
      }
    }
    this.connect();
    const status = [this.rosterConfirmed, this.rosterDelayed, this.signalingReady].join("/");
    if (changed || status !== this.lastStatus) {
      this.lastStatus = status;
      this.changed();
    }
  }
}
