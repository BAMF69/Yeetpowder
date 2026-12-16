import { describe, expect, it } from "vitest";
import { CHAT, ChatThrottle, cleanChat, filterChat, hidePersonalInfo } from "../src/net/chatFilter";

const shown = (raw: string) => filterChat(raw).text;

describe("chat: ordinary talk passes untouched", () => {
  it.each([
    "gg wp", "nice yeet!", "rocket jump at 3 o'clock", "I have 2 grenades left", "round 5 of 10", "1v1 me",
    "I got 12345 yeeters", "5 players left", "the grape scrape class pass assassin", "Scunthorpe is a town",
    "peacock Hancock Atwater shiitake", "flame retardant paint", "meet me at the park dot com", "look at that, wow",
    "ak47 vs m16", "who has the gatling? it is on the roof",
  ])("%s", (line) => {
    const r = filterChat(line);
    expect(r).toEqual({ text: line, ok: true, hidden: false, masked: false });
  });
});

describe("chat: obscenities are masked, disguises included", () => {
  it.each([
    ["this is fucking great", "this is f****** great"],
    ["FUCK", "F***"],
    ["sh1t", "s***"],
    ["a$$", "a**"],
    ["b!tch", "b****"],
    ["fuuuuuck you", "f******* you"],
    ["f u c k", "f * * *"],
    ["f.u.c.k", "f******"],
    ["you are an ass.", "you are an a**."],
    ["dumbass!!", "d******!!"],
    ["fuсk", "f***"], // the c is Cyrillic
    ["fück", "f***"],
  ])("%s", (raw, expected) => {
    const r = filterChat(raw);
    expect(r.text).toBe(expected);
    expect(r.masked).toBe(true);
    expect(r.ok).toBe(true);
  });

  it("keeps the rest of the line", () => {
    expect(shown("well shit that hurt")).toBe("well s*** that hurt");
  });
});

describe("chat: personal information is hidden", () => {
  it.each([
    "call me at 555-123-4567",
    "call me at (555) 123 4567",
    "call me at +1 555 123 4567",
    "call me at 5551234567",
    "call me at five five five one two three four",
    "call me at 5 5 5 . 1 2 3 . 4 5 6 7",
    "mail bob@example.com now",
    "mail bob [at] example [dot] com now",
    "mail bob(at)example.co.uk now",
    "go to https://evil.example/path now",
    "go to www.example.com now",
    "go to discord.gg/abc123 now",
    "go to example dot com now".replace("dot", "[dot]"),
    "my ip is 192.168.1.20 ok",
    "i am at 123 Main St ok",
    "i am at 12 maple avenue apt 4 ok",
    "i am at 9 Oak Ridge Rd ok",
    "i am at PO Box 123 ok",
    "i am in Springfield IL 62704 ok",
    "i am in SW1A 1AA ok",
    "my address is 5 Elm Street",
    "i live at the red house",
    "add me on snapchat bobby99",
    "my discord is bobby#1234",
    "my phone is whatever",
  ])("%s", (raw) => {
    const r = filterChat(raw);
    expect(r.hidden).toBe(true);
    // a line that is nothing but the detail is not sent at all; otherwise the mark stands where it was
    if (r.ok) expect(r.text).toContain(CHAT.mark);
    // none of the detail survives
    expect(r.text).not.toMatch(/555|123|4567|example|evil|192|Main|maple|Oak|62704|SW1A|Elm|bobby|red house|whatever/i);
  });

  it("keeps the words around it", () => {
    expect(shown("call me at 555-123-4567 later")).toBe(`call me at ${CHAT.mark} later`);
  });

  it("merges neighbouring marks into one", () => {
    expect(hidePersonalInfo("bob@example.com 555-123-4567").text).toBe(CHAT.mark);
  });

  it("hides only the state and ZIP of a city line, and the rest of a contact phrase", () => {
    expect(shown("i am in Springfield IL 62704 ok")).toBe(`i am in Springfield ${CHAT.mark} ok`);
    expect(shown("gg add me on snapchat bobby99")).toBe(`gg ${CHAT.mark}`);
  });

  it("does not send a line that is only the mark", () => {
    const r = filterChat("555-123-4567");
    expect(r).toEqual({ text: "", ok: false, hidden: true, masked: false });
  });

  it("cuts to length after hiding, so a cut cannot leave half a number", () => {
    const line = "x".repeat(CHAT.maxLength - 4) + " 5551234567";
    const r = filterChat(line);
    expect(r.text.length).toBeLessThanOrEqual(CHAT.maxLength);
    expect(r.text).not.toMatch(/\d{3}/);
  });
});

describe("chat: cleaning and bad input", () => {
  it("strips control, invisible and angle bracket characters, and collapses spaces", () => {
    expect(cleanChat("  a\u0000b​c <b>  d\n\te ")).toBe("abc b d e");
  });
  it("never throws on odd input", () => {
    for (const raw of [undefined, null, 5, {}, [], "", " ", "‮", "x".repeat(100_000)]) expect(() => filterChat(raw)).not.toThrow();
    expect(filterChat(undefined).ok).toBe(false);
    expect(filterChat("   ").ok).toBe(false);
  });
  it("is fast on long hostile input", () => {
    const start = Date.now();
    filterChat("1 ".repeat(5000)); filterChat("a.".repeat(5000)); filterChat("f ".repeat(5000));
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe("chat: send limit", () => {
  it("allows a burst, then one line per gap", () => {
    const t = new ChatThrottle();
    expect(["a", "b", "c"].map((s, i) => t.allow(0, i, s))).toEqual(["ok", "ok", "ok"]);
    expect(t.allow(0, 3, "d")).toBe("slow");
    expect(t.allow(0, CHAT.gapMs + 10, "e")).toBe("ok");
    expect(t.allow(0, CHAT.gapMs + 11, "f")).toBe("slow");
  });
  it("drops the same line said again at once, in any case, but not later", () => {
    const t = new ChatThrottle();
    expect(t.allow(0, 0, "GG")).toBe("ok");
    expect(t.allow(0, 2000, "gg")).toBe("repeat");
    expect(t.allow(0, CHAT.repeatMs + 100, "gg")).toBe("ok");
  });
  it("keeps seats apart, and forget gives the next player a full burst", () => {
    const t = new ChatThrottle();
    for (let i = 0; i < 3; i++) t.allow(0, i, String(i));
    expect(t.allow(0, 5, "x")).toBe("slow");
    expect(t.allow(1, 5, "x")).toBe("ok");
    t.forget(0);
    expect(t.allow(0, 6, "y")).toBe("ok");
  });
});
