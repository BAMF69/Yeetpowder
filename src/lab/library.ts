// ---------------------------------------------------------------------------
// library.ts
// Purpose : Animation Lab: the imported clips. Lists the .glb files the dev server serves from Yeetpowder/animations
//           (vite.config.ts labAnimations), loads each, and turns every clip into a catalog entry.
// Usage   : const clips = await loadClipLibrary((done, total) => ...)
// Notes   : The same clip often sits in several exports (Meshy re-exports Running and Walking with every batch):
//           a clip whose name AND length match one already listed is skipped and its file is noted as another
//           source. Same name, different length = a different take: listed with its file as a suffix.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import type * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Log } from "../core/log";

export interface ClipEntry {
  kind: "clip";
  id: string;
  name: string;
  /** Seconds. */
  duration: number;
  clip: THREE.AnimationClip;
  /** The loaded scene the clip was made for (its rig is the retarget source). */
  source: THREE.Object3D;
  file: string;
  /** Other files carrying the same clip. */
  alsoIn: string[];
  /** Short group label: the export it came from. */
  group: string;
}

interface Listing { folder: string; files: { file: string; size: number }[] }

const SWAT_SOURCE = "assets/models/quaternius/modular_men/Swat.gltf";

/** Retargetable body clips from the bundled, CC0 SWAT preview rig. The game catalog remains separate. */
export async function loadCandidateClips(): Promise<Map<string, ClipEntry>> {
  try {
    const { scene, animations } = await new GLTFLoader().loadAsync(SWAT_SOURCE);
    return new Map(animations.map((clip) => [clip.name, {
      kind: "clip", id: `candidate:${clip.name}`, name: prettyClipName(clip.name), duration: clip.duration,
      clip, source: scene, file: SWAT_SOURCE, alsoIn: [], group: "Quaternius SWAT",
    }]));
  } catch (err) {
    Log.warn("lab", `Candidate animations did not load: ${String(err)}`);
    return new Map();
  }
}

/** "Meshy_AI_..._animated_mixamo_All_animation (1).glb" -> "All animation (1)". */
export function shortFileLabel(file: string): string {
  const base = file.replace(/\.glb$/i, "");
  const tail = base.match(/mixamo_(.+)$/i)?.[1] ?? base;
  return tail.replace(/_/g, " ").trim();
}

/** "Charged_Upward_Slash" -> "Charged Upward Slash"; "_360_Power_Spin_Jump" -> "360 Power Spin Jump". */
export function prettyClipName(name: string): string {
  return name.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

export async function loadClipLibrary(progress: (done: number, total: number) => void = () => {}): Promise<{ folder: string; clips: ClipEntry[] }> {
  const res = await fetch("lab-animations/index.json");
  if (!res.ok) throw new Error(`Animation listing failed (${res.status}): is this the Vite dev server?`);
  const listing = (await res.json()) as Listing;
  const loader = new GLTFLoader();
  const clips: ClipEntry[] = [];
  let done = 0;
  progress(0, listing.files.length);
  // load in parallel, then list in file order so the catalog is stable
  const loaded = await Promise.all(listing.files.map(async ({ file }) => {
    try {
      const gltf = await loader.loadAsync(`lab-animations/${encodeURIComponent(file)}`);
      return { file, gltf };
    } catch (err) {
      Log.warn("lab", `${file} did not load: ${String(err)}`);
      return { file, gltf: null };
    } finally {
      progress(++done, listing.files.length);
    }
  }));
  for (const { file, gltf } of loaded) {
    if (!gltf) continue;
    for (const clip of gltf.animations) {
      if (clip.duration < 0.1) continue; // a bind-pose stub ("clip0|baselayer"), not an animation
      const same = clips.find((c) => c.clip.name === clip.name && Math.abs(c.duration - clip.duration) < 0.01);
      if (same) { same.alsoIn.push(file); continue; }
      const clash = clips.some((c) => c.clip.name === clip.name);
      const label = shortFileLabel(file);
      clips.push({
        kind: "clip",
        id: `clip:${file}:${clip.name}`,
        name: prettyClipName(clip.name) + (clash ? ` (${label})` : ""),
        duration: clip.duration,
        clip,
        source: gltf.scene,
        file,
        alsoIn: [],
        group: label,
      });
    }
  }
  Log.info("lab", `${clips.length} clips from ${listing.files.length} files in ${listing.folder}`);
  return { folder: listing.folder, clips };
}
