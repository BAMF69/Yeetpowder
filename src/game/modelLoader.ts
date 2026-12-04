import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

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
