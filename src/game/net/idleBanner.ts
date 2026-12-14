// ---------------------------------------------------------------------------
// idleBanner.ts
// Purpose : The warning a remote player sees before the room removes them for being idle (idlePolicy.ts):
//           "MOVE OR YOU'LL BE REMOVED · 24". It disappears as soon as they play again.
// Usage   : const banner = new IdleBanner(); banner.update(snapshot.afk, mySlot) per snapshot; banner.dispose()
// Notes   : Plain DOM over the game, in the Blast Zone colours; aria-live so screen readers announce it once.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

/** Seconds left for this slot, or null when it is not being warned. */
export function idleSecondsLeft(afk: Array<[number, number]> | undefined, slot: number): number | null {
  if (slot < 0 || !Array.isArray(afk)) return null;
  const hit = afk.find((entry) => Array.isArray(entry) && entry[0] === slot);
  return hit && Number.isFinite(hit[1]) ? Math.max(0, Math.round(hit[1])) : null;
}

export class IdleBanner {
  private readonly el = document.createElement("div");

  constructor(host: HTMLElement = document.body) {
    this.el.setAttribute("role", "status");
    this.el.setAttribute("aria-live", "polite");
    Object.assign(this.el.style, {
      position: "fixed", left: "50%", top: "18%", transform: "translateX(-50%)", zIndex: "40", display: "none",
      padding: "10px 18px", background: "rgba(20,20,22,0.88)", color: "#ffd23f", border: "2px solid #ff3d8b",
      font: "700 clamp(14px, 2.4vw, 22px) system-ui, sans-serif", letterSpacing: "0.06em", pointerEvents: "none",
      textAlign: "center",
    } satisfies Partial<CSSStyleDeclaration>);
    host.append(this.el);
  }

  update(afk: Array<[number, number]> | undefined, slot: number): void {
    const left = idleSecondsLeft(afk, slot);
    if (left === null) { this.el.style.display = "none"; return; }
    this.el.textContent = `MOVE OR YOU'LL BE REMOVED · ${left}`;
    this.el.style.display = "block";
  }

  dispose(): void { this.el.remove(); }
}

// ---------------------------------------------------------------------------
// End of idleBanner.ts
// ---------------------------------------------------------------------------
