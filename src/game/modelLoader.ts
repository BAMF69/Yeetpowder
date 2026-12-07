import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { retainSharedArt } from "./threeHost";

export function installedIosApp(): boolean {
  const nav = typeof navigator === "undefined" ? undefined : navigator as Navigator & { standalone?: boolean };
  return nav?.standalone === true;
}

export function modelLoader(): GLTFLoader {
  // production models are meshopt-compressed by tools/optimize_assets.mjs (dist/ only; public/ stays plain)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (installedIosApp()) {
    loader.register((parser) => {
      // iOS home-screen apps can have a different WebGL image upload path than Safari tabs.
      parser.textureLoader = new TextureLoader(parser.options.manager).setCrossOrigin(parser.options.crossOrigin);
      return { name: "yeet-dom-textures" };
    });
  }
  return loader;
}

/**
 * A loader for models kept for the whole page (weapon, equipment and operator art shared by every world): each
 * loaded scene is marked retained, so disposeScene leaves its geometry, materials and textures alone when a world
 * closes. Without it, Quick Play -> Add local player (YeetWorld -> ArenaWorld) freed the shared gun materials and
 * every gun in hand and on the pickups drew invisible (playtest 2026-12-06).
 */
export function sharedModelLoader(): Pick<GLTFLoader, "loadAsync"> {
  const loader = modelLoader();
  return {
    loadAsync: async (url: string, onProgress?: (event: ProgressEvent) => void) => {
      const gltf = await loader.loadAsync(url, onProgress);
      retainSharedArt(gltf.scene);
      return gltf;
    },
  };
}
