// ---------------------------------------------------------------------------
// humanCheck.ts
// Purpose : Cloudflare Turnstile, the "are you a person" check, before a browser gets relay credentials for an
//           online room (peerRelay.ts; the TURN Worker verifies the token, server/turnstile.ts). Scripts that open
//           rooms or fill them get no relay, so they cost nothing.
// Usage   : const token = await humanToken(siteKey)   // rejects with HUMAN_FAILED
// Notes   : Loads Cloudflare's script only when an online room is opened, never at boot. Usually invisible
//           ("interaction-only"): the box appears only when Cloudflare wants a click. One token per relay fetch;
//           credentials are reused for an hour, so a player sees at most one check an hour.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

export const HUMAN_FAILED = "Couldn’t confirm you’re a person, so the online room wasn’t opened. Try again.";
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const WAIT_MS = 90_000;

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}

let loading: Promise<Turnstile> | null = null;

function loadScript(): Promise<Turnstile> {
  const ready = (window as unknown as { turnstile?: Turnstile }).turnstile;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = SCRIPT;
    tag.async = true;
    tag.onload = () => {
      const t = (window as unknown as { turnstile?: Turnstile }).turnstile;
      if (t) resolve(t); else reject(new Error("turnstile missing after load"));
    };
    tag.onerror = () => { loading = null; reject(new Error("turnstile script blocked")); };
    document.head.append(tag);
  });
  return loading;
}

/** A fresh Turnstile token for siteKey. Shows Cloudflare's box only if it needs a click. */
export async function humanToken(siteKey: string): Promise<string> {
  const turnstile = await loadScript().catch(() => { throw new Error(HUMAN_FAILED); });
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", left: "50%", bottom: "12%", transform: "translateX(-50%)", zIndex: "2147483647" });
  document.body.append(box);
  let id = "";
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(HUMAN_FAILED)), WAIT_MS);
      id = turnstile.render(box, {
        sitekey: siteKey,
        appearance: "interaction-only",
        action: "online-room",
        callback: (token: string) => { window.clearTimeout(timer); resolve(token); },
        // the code says why (e.g. 110200: this page's address is not on the site key's hostname list)
        "error-callback": (code?: string) => { window.clearTimeout(timer); reject(new Error(code ? `${HUMAN_FAILED} (Cloudflare error ${code})` : HUMAN_FAILED)); },
        "expired-callback": () => { window.clearTimeout(timer); reject(new Error(HUMAN_FAILED)); },
      });
    });
  } finally {
    if (id) turnstile.remove(id);
    box.remove();
  }
}

// ---------------------------------------------------------------------------
// End of humanCheck.ts
// ---------------------------------------------------------------------------
