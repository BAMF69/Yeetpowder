// ---------------------------------------------------------------------------
// botChat.ts
// Purpose : Bots that talk in the room's text chat like real players: "glhf" when a match starts, "gg" when it ends,
//           trash talk after a knockout ("pwned", "git gud"), now and then with a typo. Persona bots
//           (botPersonas.ts) mix in lines about their own playstyle.
// Usage   : const banter = new BotBanter(seed); banter.matchStart(bots, now); banter.knockout(bot, now);
//           banter.matchEnd(bots, winners, now); for (const l of banter.take(now)) say(l.slot, l.text)
// Notes   : No three or DOM import; seeded (Park-Miller), so a room replays the same banter. Room.ts owns one and
//           decides who is a bot; this only picks lines and times. Lines and numbers: data/bot_chat.json.
//           Each line waits a "typing" delay, each bot has a cooldown, and lines from different bots are spaced by
//           `roomGap`, so eight bots never flood the feed. Typos: one swapped, dropped, doubled or neighbouring key.
// Pseudocode
//   event (start, KO, end) -> for each bot that rolls its chance and is off cooldown: queue (slot, line, due)
//   take(now): lines that are due, at most one per roomGap; the rest wait
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
import data from "../../../data/bot_chat.json";
import type { BotSkill } from "./bot";
import type { PersonaId } from "./botPersonas";

export const BOT_CHAT = data;

/** A bot seat as the banter sees it. */
export interface Talker { slot: number; skill: BotSkill; persona: PersonaId | null }

export interface BotLine { slot: number; text: string }

const PM_M = 2147483647;
const RECENT = 6; // lines remembered against repeats

/** Letters next to each other on a QWERTY keyboard: a fat-fingered key. */
const NEAR: Record<string, string> = {
  q: "wa", w: "qes", e: "wrd", r: "etf", t: "ryg", y: "tuh", u: "yij", i: "uok", o: "ipl", p: "ol",
  a: "qsz", s: "adw", d: "sfe", f: "dgr", g: "fht", h: "gjy", j: "hku", k: "jli", l: "ko",
  z: "xa", x: "zcs", c: "xvd", v: "cbf", b: "vng", n: "bmh", m: "nj",
};

/** One typo in `text` (a letter swapped with its neighbour, dropped, doubled, or hit beside), from `roll` in [0, 1). */
export function typo(text: string, roll: () => number): string {
  const letters = [...text].flatMap((c, i) => /[a-z]/i.test(c) ? [i] : []);
  if (letters.length < 2) return text;
  const i = letters[Math.floor(roll() * letters.length)];
  const c = text[i];
  const kind = Math.floor(roll() * 4);
  if (kind === 0 && i + 1 < text.length && /[a-z]/i.test(text[i + 1]) && text[i + 1] !== c) {
    return text.slice(0, i) + text[i + 1] + c + text.slice(i + 2); // "teh"
  }
  if (kind === 1 && text.replace(/\s/g, "").length > 3) return text.slice(0, i) + text.slice(i + 1); // "ez clp"
  const near = NEAR[c.toLowerCase()];
  if (kind === 2 && near) {
    const k = near[Math.floor(roll() * near.length)];
    return text.slice(0, i) + (c === c.toUpperCase() ? k.toUpperCase() : k) + text.slice(i + 1); // "gg ws"
  }
  return text.slice(0, i) + c + c + text.slice(i); // "ggg"
}

export class BotBanter {
  private seed: number;
  private queue: (BotLine & { due: number })[] = [];
  private readonly quietUntil = new Map<number, number>();
  private nextAt = 0;
  /** Lines said or queued lately: another bot picks something else, so two bots never echo "glhf everyone". */
  private recent: string[] = [];

  constructor(seed: number) { this.seed = Math.max(1, Math.floor(Math.abs(seed)) % PM_M); }

  private rand(): number { this.seed = (this.seed * 16807) % PM_M; return (this.seed - 1) / (PM_M - 1); }
  private pick(list: readonly string[]): string {
    const fresh = list.filter((l) => !this.recent.includes(l));
    const from = fresh.length ? fresh : list;
    const line = from[Math.floor(this.rand() * from.length)];
    this.recent = [...this.recent, line].slice(-RECENT);
    return line;
  }
  private between([lo, hi]: readonly number[]): number { return lo + this.rand() * (hi - lo); }

  /** The match began: some bots say hello. */
  matchStart(bots: readonly Talker[], now: number): void {
    for (const b of bots) if (b.persona && this.rand() < data.chance.greet) this.add(b, this.pick(data.greet), now + this.between(data.delay.greet));
  }

  /** A bot knocked someone out: maybe trash talk, in its persona's voice now and then. */
  knockout(bot: Talker, now: number): void {
    if (!bot.persona || now < (this.quietUntil.get(bot.slot) ?? 0) || this.rand() >= data.chance.taunt) return;
    const own = data.personaTaunt[bot.persona];
    const line = own && this.rand() < data.chance.personaTaunt ? this.pick(own) : this.pick(data.taunt);
    this.add(bot, line, now + this.between(data.delay.taunt));
  }

  /** The match is over: winners gloat, the rest say gg (or blame the lag). Cooldowns do not stop a gg. */
  matchEnd(bots: readonly Talker[], winners: readonly number[], now: number): void {
    for (const b of bots) {
      if (!b.persona || this.rand() >= data.chance.gg) continue;
      this.add(b, this.pick(winners.includes(b.slot) ? data.ggWin : data.ggLose), now + this.between(data.delay.gg), true);
    }
  }

  /** Lines that are due now, at most one per `roomGap` across the room; later ones keep waiting. */
  take(now: number): BotLine[] {
    const out: BotLine[] = [];
    this.queue.sort((a, b) => a.due - b.due);
    while (this.queue.length && this.queue[0].due <= now && now >= this.nextAt) {
      const { slot, text } = this.queue.shift()!;
      out.push({ slot, text });
      this.nextAt = now + data.roomGap;
    }
    return out;
  }

  /** A seat's bot left (a human took it, or the round reset): its pending lines go with it. */
  forget(slot: number): void { this.queue = this.queue.filter((l) => l.slot !== slot); this.quietUntil.delete(slot); }

  /** Drop everything pending (a new round). */
  clear(): void { this.queue = []; this.quietUntil.clear(); this.nextAt = 0; this.recent = []; }

  private add(bot: Talker, line: string, due: number, ignoreCooldown = false): void {
    if (!ignoreCooldown && due < (this.quietUntil.get(bot.slot) ?? 0)) return;
    if (this.queue.some((l) => l.slot === bot.slot)) return; // one pending line per bot
    let text = line;
    if (this.rand() < data.typo[bot.skill]) text = typo(text, () => this.rand());
    if (this.rand() < data.lowercase) text = text.toLowerCase();
    this.queue.push({ slot: bot.slot, text, due });
    this.quietUntil.set(bot.slot, due + data.botCooldown);
  }
}
