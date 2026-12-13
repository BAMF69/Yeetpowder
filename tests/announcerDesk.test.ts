import { describe, expect, it } from "vitest";
import rules from "../data/announcer_priority.json";
import dialogue from "../data/dialogue.json";
import { AnnouncerDesk } from "../src/core/announcerDesk";

const desk = () => new AnnouncerDesk(rules);
/** Offers lines at `now`, then reads what is said once they have been held. */
const moment = (d: AnnouncerDesk, now: number, ...ids: string[]) => {
  for (const id of ids) d.offer(id, now);
  const next = d.next(now + rules.hold_s);
  if (next) d.started(next.id, now + rules.hold_s, 1);
  return next;
};

describe("announcer desk", () => {
  it("says only the most important line of a moment", () => {
    const d = desk();
    expect(moment(d, 0, "bonked", "knockout", "headshot")?.id).toBe("headshot");
    expect(d.next(5)).toBeNull();
  });

  it("lets a higher line cut a lower one, and drops a lower one", () => {
    const d = desk();
    moment(d, 0, "knockout");
    expect(moment(d, 0.4, "bonked")).toBeNull();
    expect(moment(d, 0.5, "grenade_slash")).toEqual({ id: "grenade_slash", cut: true });
    expect(moment(d, 0.8, "bashed")).toBeNull();
    expect(d.next(5)).toBeNull();
  });

  it("never loses a match line, which waits instead of cutting", () => {
    const d = desk();
    moment(d, 0, "headshot");
    expect(moment(d, 0.3, "ten_seconds")).toBeNull();
    expect(d.next(2)).toEqual({ id: "ten_seconds", cut: false });
  });

  it("keeps match lines in order, with match point after the knockout that brought it", () => {
    const d = desk();
    expect(moment(d, 0, "match_point", "knockout")?.id).toBe("knockout");
    expect(d.next(1)).toBeNull();
    expect(d.next(1.5)?.id).toBe("match_point");
    const e = desk();
    expect(moment(e, 0, "time", "you_win")?.id).toBe("time");
    expect(e.next(2)?.id).toBe("you_win");
  });

  it("keeps flavour for quiet moments and does not repeat itself", () => {
    const d = desk();
    moment(d, 0, "knockout");
    expect(moment(d, 4, "big_air")).toBeNull();
    expect(moment(d, 7, "bonked")?.id).toBe("bonked");
    expect(d.offer("bonked", 12)).toBe(false);
  });

  it("ranks every announcer line the game speaks in a match", () => {
    const menuOnly = /^(welcome|title_alt|menu_play|loading)(_[a-h])?$/;
    for (const { id } of dialogue.lines) {
      if (!id.startsWith("announcer.") || menuOnly.test(id.slice(10))) continue;
      const name = id.slice(10), base = name.startsWith("streak_") ? name : name.replace(/_[a-h]$/, "").replace(/^yotm_alt$/, "yotm");
      expect(desk().offer(base, 0), id).toBe(true);
    }
  });
});
