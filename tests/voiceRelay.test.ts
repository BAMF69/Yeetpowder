// ---------------------------------------------------------------------------
// voiceRelay.test.ts
// Purpose : Voice must be relay-only (no player addresses shared) and fail closed when no relay is set up.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { relayPeerOptions, validVoiceRelay } from "../src/net/voiceRelay";
import { parseCloudflareIce, relayConfigured, relayFor, turnCredential, turnRelayFromEnv } from "../server/turnCredentials";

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

describe("Cloudflare TURN", () => {
  const env = { YEET_CF_TURN_KEY_ID: "abc123", YEET_CF_TURN_TOKEN: "tok" };
  const reply = (body: unknown, ok = true) => async () => ({ ok, status: ok ? 201 : 401, json: async () => body });

  it("reads both answer shapes and drops STUN", () => {
    const listed = parseCloudflareIce({ iceServers: [
      { urls: ["stun:stun.cloudflare.com:3478"] },
      { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp", "stun:x"], username: "u", credential: "c" },
    ] });
    expect(listed?.urls).toEqual(["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"]);
    expect(parseCloudflareIce({ iceServers: { urls: ["turn:t:3478"], username: "u", credential: "c" } })?.username).toBe("u");
    expect(parseCloudflareIce({ iceServers: [{ urls: ["stun:s"] }] })).toBeUndefined();
    expect(parseCloudflareIce(null)).toBeUndefined();
  });

  it("asks the API with the key and fails closed on errors", async () => {
    let asked = "";
    const ok = await relayFor(env, "id", async (url, init) => {
      asked = `${url} ${init.headers.Authorization}`;
      return reply({ iceServers: [{ urls: ["turn:t:3478"], username: "u", credential: "c" }] })();
    });
    expect(asked).toBe("https://rtc.live.cloudflare.com/v1/turn/keys/abc123/credentials/generate-ice-servers Bearer tok");
    expect(ok?.urls).toEqual(["turn:t:3478"]);
    expect(await relayFor(env, "id", reply({}, false))).toBeUndefined();
    expect(await relayFor(env, "id", async () => { throw new Error("offline"); })).toBeUndefined();
    expect(relayConfigured(env)).toBe(true);
    expect(relayConfigured({})).toBe(false);
  });
});
