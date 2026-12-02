import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export function installedIosApp(): boolean {
  const nav = typeof navigator === "undefined" ? undefined : navigator as Navigator & { standalone?: boolean };
  return nav?.standalone === true;
}

export function modelLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  if (installedIosApp()) {
    loader.register((parser) => {
      // iOS home-screen apps can have a different WebGL image upload path than Safari tabs.
      parser.textureLoader = new TextureLoader(parser.options.manager).setCrossOrigin(parser.options.crossOrigin);
      return { name: "yeet-dom-textures" };
    });
  }
  return loader;
}
