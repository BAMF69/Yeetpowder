// ---------------------------------------------------------------------------
// prefetch.ts
// Purpose : Downloads the warm start's files into the browser's HTTP cache during the 5 s title intro, without
//           parsing or decoding them (2026-12-15, a 20 s first load on OpenGame). The intro stutters when models and
//           sounds are decoded beside it (warmStart.ts waits for it for that reason), but a plain download costs it
//           almost no CPU. When the warm start's loaders ask for the same files they come from the cache.
// Usage   : prefetchWarmFiles(operator) when the title intro starts (warmStart.ts prefetchWarm)
// Notes   : Six downloads at a time, like the sound loader. Failures are ignored: the loaders fetch again. Debug:
//           the PREFETCH line on the "net" log channel.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-12-15
// ---------------------------------------------------------------------------
import { Log } from "../core/log";
import type { OperatorId } from "../net/profile";
import { meshyArtUrls } from "./yeet/meshyArt";
import { operatorArtUrl } from "./yeet/operatorArt";
import { matchSoundUrls } from "./yeet/sound";
import { terrainTextureUrls } from "./yeet/terrainMaterials";
import { vinishVfxUrls } from "./yeet/vinishVfx";

const CONCURRENCY = 6;

/** The warm start's files, biggest wait first: art, then sounds, effects and textures. */
export function warmFileUrls(operator: OperatorId): string[] {
  return [...new Set([...meshyArtUrls(), operatorArtUrl(operator), ...matchSoundUrls(), ...vinishVfxUrls(), ...terrainTextureUrls()])];
}

/** Fetches every file once and drops the bytes; resolves when all have finished or failed. */
export async function prefetchFiles(urls: string[], signal?: AbortSignal): Promise<void> {
  const started = performance.now();
  const queue = [...urls];
  let ok = 0;
  const worker = async (): Promise<void> => {
    for (let url = queue.shift(); url && !signal?.aborted; url = queue.shift()) {
      try {
        const res = await fetch(url, { signal });
        await res.arrayBuffer(); // the body must be read in full for the cache to keep it
        if (res.ok) ok++;
      } catch { /* the loader fetches it again */ }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  Log.info("net", `PREFETCH ${ok}/${urls.length} files in ${Math.round(performance.now() - started)} ms`);
}

// ---------------------------------------------------------------------------
// End of prefetch.ts
// ---------------------------------------------------------------------------
