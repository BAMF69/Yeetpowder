// ---------------------------------------------------------------------------
// assetFetch.ts
// Purpose : Image loading that survives a bad connection: a few tries with a pause between, then a warning and the
//           stand-in kept, never a thrown error (playtest 2026-11-29: on GitHub Pages a phone's failed texture
//           download rejected with an Event and crashed the game after the loading screen).
// Usage   : const img = await loadImageSoft("assets/x.jpg", "terrain"); if (img) texture.image = img;
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { Log } from "../../core/log";

export const ASSET_FETCH = { tries: 3, pauseMs: 700 };

/** The image at `url`, or null after ASSET_FETCH.tries failures (logged on `channel`). */
export async function loadImageSoft(url: string, channel: string): Promise<THREE.Texture["image"] | null> {
  for (let i = 1; i <= ASSET_FETCH.tries; i++) {
    try {
      const loaded = await new THREE.TextureLoader().loadAsync(url);
      const image = loaded.image;
      loaded.dispose();
      return image;
    } catch (err) {
      const why = err instanceof Event ? `${err.type} event` : String(err);
      Log.warn(channel, `${url}: try ${i} of ${ASSET_FETCH.tries} failed (${why})`);
      if (i < ASSET_FETCH.tries) await new Promise((r) => setTimeout(r, ASSET_FETCH.pauseMs * i));
    }
  }
  return null;
}

/** Runs `job` over `items` with at most `limit` running at once (a phone's browser drops some of 30 at a time). */
export async function inBatches<T>(items: T[], limit: number, job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length) await job(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** `load()` again after a pause if it fails, up to ASSET_FETCH.tries times; the last failure is thrown. */
export async function withRetry<T>(load: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await load(); }
    catch (err) { if (i >= ASSET_FETCH.tries) throw err; await new Promise((r) => setTimeout(r, ASSET_FETCH.pauseMs * i)); }
  }
}
