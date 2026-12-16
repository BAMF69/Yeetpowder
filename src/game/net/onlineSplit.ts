import { stepOperator, type PlayerProfile } from "../../net/profile";
import type { Snapshot } from "../../net/protocol";
import { Room } from "../../net/room";
import { TV_SEATS } from "../../net/tvCouch";
import { shell } from "../../shell/app";
import { connectParty, type PartySession } from "./partySession";
import { localProfile } from "../playerProfile";
import { TvHost } from "./tvHost";

export interface SplitGuest {
  profile: PlayerProfile;
  session?: PartySession;
  abort: AbortController;
  phone?: number;
  note: string;
  phoneView?: string;
}

export class OnlineSplit {
  openQrOnEntry = true;
  primaryEnabled = true;
  private restoreRequested = false;
  private readonly disabledDevices = new Set<number>();

  removePrimary(): void {
    this.primaryEnabled = false;
    this.restoreRequested = false;
    if (this.primary.watching) this.primary.cancelClaim();
    else this.primary.transport.send({ t: "releaseSeat" });
  }

  restorePrimary(): void {
    this.primaryEnabled = true;
    this.restoreRequested = true;
  }

  enableDevices(): void { this.disabledDevices.clear(); }

  removeGuest(guest: SplitGuest): void {
    if (guest.phone !== undefined) {
      this.host.kick(guest.phone); // its seat token no longer gets it back in (couchGuard.ts)
      return;
    }
    for (const [index, device] of this.devices) if (device === guest) {
      this.disabledDevices.add(index);
      this.remove(this.devices, index);
      break;
    }
  }
  /** Player 1 on keyboard and mouse (device 0) or on the first pad. `pinned` (a pad's join press decided it) beats the last-used device. */
  get keyboard(): boolean { return this.primary.input === "keyboard" || (this.primary.input === "auto" && (this.pinned ?? !shell.input.lastDevice.startsWith("pad_"))); }
  readonly devices = new Map<number, SplitGuest>();
  readonly phones = new Map<number, SplitGuest>();
  readonly host: TvHost;
  private readonly phoneLobby: Room;
  private lastPhoneSnapshot: Snapshot | null = null;

  constructor(readonly primary: PartySession, private readonly pinned?: boolean) {
    this.phoneLobby = new Room("PAD", { ...primary.options, capacity: TV_SEATS, botFill: false, botCount: 0 });
    this.phoneLobby.mixedCouch = true;
    this.host = new TvHost(this.phoneLobby, shell.params.has("local-link"));
    this.host.onJoin = (slot, profile) => {
      const existing = this.phones.get(slot);
      if (existing) {
        this.setProfile(existing, profile);
        existing.phoneView = undefined;
        return;
      }
      this.phoneLobby.setProfile(slot, profile);
      if (this.guests.length >= TV_SEATS - 1) {
        this.host.rejectSeat(slot, "This split-screen already has four local players.");
        return;
      }
      this.phones.set(slot, this.open(profile, slot));
    };
    this.host.onLeave = (slot) => this.remove(this.phones, slot);
    this.host.onProfile = (slot, profile) => {
      const guest = this.phones.get(slot);
      if (guest && profile) this.setProfile(guest, profile);
    };
    this.host.onInput = (slot, inputs) => {
      const guest = this.phones.get(slot);
      if (!guest?.session || guest.session.watching) return;
      for (const input of inputs) guest.session.transport.queue({ ...input, seq: ++guest.session.inputSeq, round: guest.session.round });
      guest.session.transport.flush();
    };
  }

  get guests(): SplitGuest[] { return [...this.devices.values(), ...this.phones.values()]; }

  /**
   * The guest seated on a local device. A new controller joins only when `join` (it pressed A this frame:
   * press to join, playtest 2026-12-06), so a pad lying on the table takes no seat. A removed one also comes back
   * that way: pressing a join button is a clear request.
   */
  device(index: number, connected: boolean, join = false): SplitGuest | undefined {
    if (!connected) { this.remove(this.devices, index); return; }
    let guest = this.devices.get(index);
    if (!guest && join) this.disabledDevices.delete(index);
    if (this.disabledDevices.has(index)) return;
    if (!guest && join && this.guests.length < TV_SEATS - 1) {
      guest = this.open({ name: "Player", operator: "navy" });
      this.devices.set(index, guest);
    }
    return guest;
  }

  cycle(guest: SplitGuest, direction: number): void {
    this.setProfile(guest, { ...guest.profile, operator: stepOperator(guest.profile.operator, direction) });
  }

  setProfile(guest: SplitGuest, profile: PlayerProfile): void {
    guest.profile = profile;
    if (guest.phone !== undefined) this.phoneLobby.setProfile(guest.phone, profile);
    if (guest.session?.watching) guest.session.updateClaimProfile(profile);
    else guest.session?.transport.send({ t: "profile", profile });
  }

  private open(profile: PlayerProfile, phone?: number): SplitGuest {
    const guest: SplitGuest = { profile, phone, abort: new AbortController(), note: "Connecting to room" };
    if (this.primary.offline) {
      const session = this.primary.addOfflineSeat(profile);
      guest.session = session ?? undefined;
      guest.note = session ? "" : "Waiting for an open slot";
      return guest;
    }
    void connectParty({ t: "join", code: this.primary.code, spectate: true, profile }, guest.abort.signal, false, this.primary.lan).then(session => {
      if (guest.abort.signal.aborted) { session.close(); return; }
      session.auxiliary = true;
      guest.session = session;
      guest.note = "Waiting for an open slot";
      session.claim(guest.profile, (ok, reason) => {
        guest.note = ok ? "" : reason;
        if (ok) session.transport.send({ t: "profile", profile: guest.profile });
      }, true);
    }).catch(error => {
      if (!guest.abort.signal.aborted) guest.note = error instanceof Error ? error.message : "Could not join the room";
    });
    return guest;
  }

  private remove(seats: Map<number, SplitGuest>, index: number): void {
    const guest = seats.get(index);
    if (!guest) return;
    guest.abort.abort();
    guest.session?.close();
    seats.delete(index);
  }

  update(): void {
    this.host.tick();
    if (this.restoreRequested && this.primary.watching) {
      this.restoreRequested = false;
      this.primary.claim(localProfile(), () => {}, true);
    }
    const snap = this.primary.latest;
    if (!snap) return;
    for (const guest of this.guests) {
      if (guest.session?.transport.status === "closed") {
        guest.session = undefined;
        guest.note = "Connection lost · reconnect to rejoin";
      }
    }
    if (snap === this.lastPhoneSnapshot || !this.phones.size) return;
    this.lastPhoneSnapshot = snap;
    const lobby = this.phoneLobby.snapshot(false);
    const guests = this.guests;
    const primaryViews = Number(this.primaryEnabled && !this.primary.watching);
    // the people on this screen, for the phones' party lobby between matches (playtest 2026-12-08)
    const named = (slot: number | undefined, fallback: PlayerProfile) => (slot !== undefined && slot >= 0 ? snap.profiles?.[slot] : undefined) ?? fallback;
    const party = [...(primaryViews ? [named(this.primary.slot, localProfile())] : []),
      ...guests.map((g) => named(g.session && !g.session.watching ? g.session.slot : undefined, g.profile))];
    for (const [phone, guest] of this.phones) {
      const actual = guest.session && !guest.session.watching ? guest.session.slot : -1;
      const slot = actual < 0 ? phone : actual;
      const data: Snapshot = actual < 0
        ? { ...lobby, localWaiting: guest.note || "Waiting for an open slot", owner: -1, events: [] }
        : { ...snap, owner: -1, localView: { index: guests.indexOf(guest) + primaryViews, count: guests.length + primaryViews,
          room: this.primary.offline ? "" : this.primary.code, party } };
      const key = `${actual}/${snap.round}/${this.primary.options.level}`;
      if (guest.phoneView === key) this.host.sendSnapshot(phone, data);
      else {
        guest.phoneView = key;
        this.host.sendSeat(phone, slot, actual < 0 ? this.phoneLobby.options : this.primary.options, { ...data, events: [] });
      }
    }
  }

  close(): void {
    for (const index of this.devices.keys()) this.remove(this.devices, index);
    for (const index of this.phones.keys()) this.remove(this.phones, index);
    this.host.close();
  }
}
