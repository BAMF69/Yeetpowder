// ---------------------------------------------------------------------------
// announcerDesk.ts
// Purpose : One announcer, one line at a time. Lines are offered as things happen; the desk holds each briefly,
//           picks the most important of the moment, and says whether it cuts off the line playing, waits or is
//           dropped. Engine-free; the pecking order is data/announcer_priority.json.
// Usage   : desk.offer(id, nowS) (false: too soon to repeat, or unknown); each frame const next = desk.next(nowS);
//           if next, stop the old clip when next.cut, play next.id, then desk.started(next.id, nowS, seconds).
// Notes   : Match-flow lines never cut; they wait their turn (wait_s only guards against a stuck queue).
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
export interface Tier { name: string; rank: number; cuts?: boolean; wait_s?: number; quiet_after_s?: number; ids: readonly string[] }
export interface DeskRules {
  hold_s: number;
  gap_s: number;
  ids_hold_s: Partial<Record<string, number>>;
  ids_repeat_s: Partial<Record<string, number>>;
  tiers: readonly Tier[];
}

interface Held { id: string; tier: Tier; ready: number; expires: number }

export class AnnouncerDesk {
  private held: Held[] = [];
  private rank = 0;
  private until = -Infinity;
  private readonly saidAt = new Map<string, number>();

  constructor(private readonly rules: DeskRules) {}

  private tierOf(id: string): Tier | undefined {
    return this.rules.tiers.find((t) => t.ids.some((p) => (p.endsWith("*") ? id.startsWith(p.slice(0, -1)) : p === id)));
  }

  offer(id: string, now: number): boolean {
    const tier = this.tierOf(id);
    if (!tier || this.held.some((h) => h.id === id)) return false;
    if (now - (this.saidAt.get(id) ?? -Infinity) < (this.rules.ids_repeat_s[id] ?? 0)) return false;
    const ready = now + (this.rules.ids_hold_s[id] ?? this.rules.hold_s);
    this.held.push({ id, tier, ready, expires: ready + (tier.wait_s ?? 0) });
    return true;
  }

  /** The line to say now, if any. Lines that may not wait and cannot be said now are forgotten. */
  next(now: number): { id: string; cut: boolean } | null {
    const due = this.held.filter((h) => h.ready <= now);
    if (!due.length) return null;
    const best = due.reduce((a, b) => (b.tier.rank > a.tier.rank ? b : a)); // ties: the first offered
    const talking = now < this.until + this.rules.gap_s;
    const cut = talking && now < this.until && !!best.tier.cuts && best.tier.rank > this.rank;
    const quiet = now >= this.until + (best.tier.quiet_after_s ?? 0);
    const say = cut || (!talking && quiet);
    // the rest of the moment is old news unless its tier can wait
    this.held = this.held.filter((h) => !(say && h === best) && (h.ready > now || (h.tier.wait_s ?? 0) > 0 && h.expires >= now));
    return say ? { id: best.id, cut } : null;
  }

  started(id: string, now: number, seconds: number): void {
    this.rank = this.tierOf(id)?.rank ?? 0;
    this.until = now + seconds;
    this.saidAt.set(id, now);
  }

  /** Someone else is using his voice (a tutorial prompt): nothing cuts it. */
  occupy(now: number, seconds: number): void {
    this.rank = Infinity;
    this.until = Math.max(this.until, now + seconds);
  }

  /** True while he is talking or about to: other voices should hold on. */
  busy(now: number): boolean {
    return now < this.until || this.held.some((h) => h.ready <= now + this.rules.hold_s);
  }

  /** Takes back waiting lines that no longer apply. */
  drop(match: (id: string) => boolean = () => true): void {
    this.held = this.held.filter((h) => !match(h.id));
  }
}
