// ---------------------------------------------------------------------------
// vite-env.d.ts
// Purpose : Type declarations for Vite features the game uses: import.meta.env / import.meta.glob (vite/client),
//           the build-time list of files under public/assets/ui/ (the ui-assets plugin in vite.config.ts) and of
//           Dotwork asset manifests (the dotwork-manifests plugin).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
// ---------------------------------------------------------------------------
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "opengame" in the OpenGame upload (tools/dev.py build --target opengame); unset elsewhere. src/core/buildTarget.ts */
  readonly VITE_TARGET?: "opengame";
  /** Where browser-hosted rooms get relay credentials (src/game/net/peerRelay.ts); default "/api/turn" on this site. */
  readonly VITE_YEET_TURN_URL?: string;
  /** Cloudflare Turnstile site key (public): online rooms ask for a human check first (humanCheck.ts). */
  readonly VITE_YEET_TURNSTILE_SITEKEY?: string;
}

declare module "virtual:lan-hosts" {
  /** The dev server's private IPv4 addresses (vite.config.ts lanHosts); empty in a production build. */
  const hosts: string[];
  export default hosts;
}

declare module "virtual:ui-assets" {
  /** Paths relative to public/assets/ui/, e.g. "glyphs/key_space.png", "theme_default.css". */
  const files: string[];
  export default files;
}

declare module "virtual:dotwork-manifests" {
  /** Page-relative URLs of public/assets/dotwork/*.assets.json, e.g. "assets/dotwork/town.assets.json". */
  const files: string[];
  export default files;
}
