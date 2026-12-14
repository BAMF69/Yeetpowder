// ---------------------------------------------------------------------------
// voiceRelay.ts
// Purpose : Relay-only room voice. Players in server rooms are strangers, so voice audio must never reveal their
//           addresses to each other: every call goes through a TURN relay and the browser is told to offer only
//           relay addresses (iceTransportPolicy "relay"). The server hands each seat short-lived TURN credentials.
// Usage   : server: send({ t: "voiceRelay", relay });  client: if (validVoiceRelay(r)) new Peer(id, relayPeerOptions(r))
// Notes   : Fails closed: no valid relay, no voice (never a fallback to direct links). docs/SECURITY_AUDIT.md.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

/** Server -> seat: this seat's relay credentials (sent after "joined", once the server has them). */
export interface VoiceRelayMsg {
  t: "voiceRelay";
  relay: VoiceRelay;
}

/** What the server sends a seat so its voice calls can use the relay. */
export interface VoiceRelay {
  urls: string[];
  username: string;
  credential: string;
  /** Only for LAN development without a relay (YEET_VOICE_DIRECT=1): direct links, addresses visible. */
  direct?: true;
}

const TURN_URL = /^turns?:[^\s]{1,200}$/;

/** True when r is a relay the client may use: TURN urls only, bounded strings. */
export function validVoiceRelay(r: unknown): r is VoiceRelay {
  if (!r || typeof r !== "object") return false;
  const v = r as Partial<VoiceRelay>;
  if (v.direct === true) return true;
  return Array.isArray(v.urls) && v.urls.length > 0 && v.urls.length <= 4 &&
    v.urls.every((u) => typeof u === "string" && TURN_URL.test(u)) &&
    typeof v.username === "string" && v.username.length > 0 && v.username.length <= 256 &&
    typeof v.credential === "string" && v.credential.length > 0 && v.credential.length <= 256;
}

/** PeerJS options that force every voice connection through the relay. */
export function relayPeerOptions(r: VoiceRelay): { config: RTCConfiguration } {
  if (r.direct) return { config: {} };
  return {
    config: {
      iceServers: [{ urls: r.urls, username: r.username, credential: r.credential }],
      iceTransportPolicy: "relay",
    },
  };
}

// ---------------------------------------------------------------------------
// End of voiceRelay.ts
// ---------------------------------------------------------------------------
