import { describe, expect, it, vi } from "vitest";
import type { ClientMsg, ServerMsg } from "../src/net/protocol";

// a shared screen's controller host answering a normal Join (playtest 2026-12-08: the phone drew its own view)
const closed = vi.fn();
function fake(receive: (m: ServerMsg) => void) {
  return { status: "open", rtt: 0, failReason: "", queue() {}, flush() {}, close: closed,
    send(m: ClientMsg) { if (m.t === "join") receive({ t: "joined", code: m.code, slot: 0, level: "coliseum", pad: true }); } };
}
vi.mock("../src/shell/app", () => ({ shell: {} }));
vi.mock("../src/game/playerProfile", () => ({ localProfile: () => ({ name: "P", operator: "navy" }) }));
vi.mock("../src/game/weaponKos", () => ({ trackLocalWeaponKos() {} }));
vi.mock("../src/game/net/netClient", () => ({ NetClient: class { constructor(_u: string, _l: number, r: (m: ServerMsg) => void) { return fake(r) as never; } } }));
vi.mock("../src/game/net/peerLink", () => ({ PeerGuest: class { constructor(r: (m: ServerMsg) => void) { return fake(r) as never; } }, PeerHost: class {} }));

describe("joining with a shared screen's code", () => {
  it("is refused as a full client, naming the code to control", async () => {
    vi.stubGlobal("location", { protocol: "https:", host: "example.test", hostname: "example.test" });
    vi.stubGlobal("window", globalThis);
    const { connectParty, ControllerCodeError } = await import("../src/game/net/partySession");
    const join = connectParty({ t: "join", code: "AMMO" }, new AbortController().signal);
    await expect(join).rejects.toBeInstanceOf(ControllerCodeError);
    await expect(join).rejects.toMatchObject({ code: "AMMO" });
    expect(closed).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
