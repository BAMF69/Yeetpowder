// ---------------------------------------------------------------------------
// peerRelayLink.test.ts
// Purpose : On the public site every PeerJS peer (room host, guest, TV) is made relay-only, and none is made at all
//           when the relay cannot be reached (fail closed, with a message the player can act on).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import { afterEach, describe, expect, it, vi } from "vitest";

const made = vi.hoisted(() => [] as Array<{ id?: string; options?: { config?: RTCConfiguration } }>);
vi.mock("peerjs", () => ({
  Peer: class {
    open = false;
    constructor(a?: unknown, b?: unknown) {
      const [id, options] = typeof a === "string" ? [a, b] : [undefined, a];
      made.push({ id, options: options as { config?: RTCConfiguration } });
    }
    on() {}
    off() {}
    destroy() {}
  },
}));
vi.mock("../src/shell/app", () => ({ shell: {} }));
vi.mock("../src/game/weaponKos", () => ({ trackLocalWeaponKos() {} }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const relay = { urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" };

function publicSite(answer: () => Promise<Response>) {
  vi.stubEnv("DEV", false); // a production build
  vi.stubGlobal("location", { hostname: "yeetpowder.com", search: "" });
  vi.stubGlobal("window", { setInterval: () => 0, clearInterval() {} });
  vi.stubGlobal("fetch", vi.fn(answer));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  made.length = 0;
});

describe("browser-hosted rooms on the public site", () => {
  it("make host and guest peers relay-only", async () => {
    publicSite(async () => new Response(JSON.stringify(relay)));
    const { PeerHost, PeerGuest } = await import("../src/game/net/peerLink");
    new PeerHost(() => {});
    new PeerGuest(() => {});
    await settle();
    expect(made).toHaveLength(2);
    for (const peer of made) {
      expect(peer.options?.config?.iceTransportPolicy).toBe("relay");
      expect(peer.options?.config?.iceServers?.[0].urls).toEqual(relay.urls);
    }
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1); // one credential fetch shared by both
  });

  it("open no room when the relay cannot be reached", async () => {
    publicSite(async () => new Response("nope", { status: 502 }));
    const { PeerHost } = await import("../src/game/net/peerLink");
    const { RELAY_FAILED } = await import("../src/game/net/peerRelay");
    const host = new PeerHost(() => {});
    await settle();
    expect(made).toHaveLength(0);
    expect(host.status).toBe("closed");
    expect(host.failReason.startsWith(RELAY_FAILED)).toBe(true);
  });
});
