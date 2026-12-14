// ---------------------------------------------------------------------------
// voiceRelay.test.ts
// Purpose : Voice must be relay-only (no player addresses shared) and fail closed when no relay is set up.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { relayPeerOptions, validVoiceRelay } from "../src/net/voiceRelay";
import { turnCredential, turnRelayFromEnv } from "../server/turnCredentials";

describe("relay-only voice", () => {
  it("forces relay transport", () => {
    const opts = relayPeerOptions({ urls: ["turn:t.example:3478"], username: "1:a", credential: "x" });
    expect(opts.config.iceTransportPolicy).toBe("relay");
    expect(opts.config.iceServers?.[0].urls).toEqual(["turn:t.example:3478"]);
  });

  it("refuses relays that are not TURN or are malformed", () => {
    expect(validVoiceRelay(undefined)).toBe(false);
    expect(validVoiceRelay({ urls: ["stun:s.example"], username: "u", credential: "c" })).toBe(false);
    expect(validVoiceRelay({ urls: [], username: "u", credential: "c" })).toBe(false);
    expect(validVoiceRelay({ urls: ["turn:t"], username: "", credential: "c" })).toBe(false);
    expect(validVoiceRelay({ urls: ["turns:t:5349"], username: "u", credential: "c" })).toBe(true);
  });

  it("makes coturn REST credentials that expire", () => {
    const { username, credential } = turnCredential("s3cret", "yeetpowder-voice-ab", 1000, 600);
    expect(username).toBe("1600:yeetpowder-voice-ab");
    expect(credential).toBe(createHmac("sha1", "s3cret").update(username).digest("base64"));
  });

  it("gives no relay (voice off) without config", () => {
    expect(turnRelayFromEnv({}, "id")).toBeUndefined();
    expect(turnRelayFromEnv({ YEET_TURN_URLS: "turn:t" }, "id")).toBeUndefined();
    const relay = turnRelayFromEnv({ YEET_TURN_URLS: "turn:t:3478, turns:t:5349", YEET_TURN_SECRET: "k" }, "id", 0);
    expect(relay?.urls).toEqual(["turn:t:3478", "turns:t:5349"]);
    expect(relay?.username).toBe(`${6 * 3600}:id`);
    expect(turnRelayFromEnv({ YEET_VOICE_DIRECT: "1" }, "id")?.direct).toBe(true);
  });
});
