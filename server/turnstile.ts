// ---------------------------------------------------------------------------
// turnstile.ts
// Purpose : Checks a Cloudflare Turnstile token (the "are you human" check) on the server side, so the TURN Worker
//           only hands relay credentials, and with them online rooms, to people, not scripts.
// Usage   : const ok = await verifyTurnstile(secret, token, ip, allowedHosts, fetch)   // { ok, why }
// Notes   : Tokens are single-use and live 5 minutes (Cloudflare's rules). The hostname Cloudflare reports must be
//           one of the game's own (a token solved on another site is refused). No Node imports: runs in the Worker.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------

type Fetch = (url: string, init: { method: string; body: FormData }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(secret: string, token: string | null, ip: string | null, hosts: string[],
  fetchFn: Fetch): Promise<{ ok: boolean; why: string }> {
  if (!token || token.length > 2048) return { ok: false, why: "no human check token" };
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  let body: { success?: boolean; hostname?: string; "error-codes"?: string[] };
  try {
    const res = await fetchFn(SITEVERIFY, { method: "POST", body: form });
    body = (await res.json()) as typeof body;
  } catch (error) {
    return { ok: false, why: `siteverify unreachable: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (body?.success !== true) return { ok: false, why: `human check failed: ${(body?.["error-codes"] ?? []).join(",") || "unknown"}` };
  if (hosts.length && (!body.hostname || !hosts.includes(body.hostname))) return { ok: false, why: `token from another site: ${body.hostname}` };
  return { ok: true, why: "" };
}

// ---------------------------------------------------------------------------
// End of turnstile.ts
// ---------------------------------------------------------------------------
