// ---------------------------------------------------------------------------
// previews.ts
// Purpose : Animation Lab: the pictures on the animation cards. One small offscreen renderer with its own copies of
//           the three actors draws any entry at any time and copies the frame into a card's 2D canvas, so dozens of
//           cards cost one WebGL context. Stills are taken at each entry's telling moment; the hovered card (or
//           every visible card, with live previews on) plays.
// Usage   : const p = new PreviewRenderer(); await p.configure(operator, weapon, fit); p.draw(entry, t, ctx)
// Notes   : Clip previews are third person with root motion off (the body stays in frame); code moves show the view
//           they were made for (first-person-only moves from the eye, the rest from outside).
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5) for the Animation Lab, 2026-11-27
// ---------------------------------------------------------------------------
import * as THREE from "three";
import { TUNING, type WeaponId } from "../core/yeet/tuning";
import type { OperatorId } from "../net/profile";
import { loadOperatorArt } from "../game/yeet/operatorArt";
import { ClipActor } from "./clipActor";
import { weaponFor, type PlayableEntry } from "./catalog";
import { ProceduralBody, ProceduralView } from "./proceduralActors";
import { buildRange } from "./stage";
import type { WeaponFit } from "./weaponFit";

export const PREVIEW_SIZE = { w: 220, h: 150 };

export class PreviewRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly tpCam = new THREE.PerspectiveCamera(30, PREVIEW_SIZE.w / PREVIEW_SIZE.h, 0.1, 60);
  private readonly fpCam = new THREE.PerspectiveCamera(TUNING.aim.hipFov, PREVIEW_SIZE.w / PREVIEW_SIZE.h, 0.02, 80);
  private readonly clip = new ClipActor();
  private readonly body = new ProceduralBody();
  private readonly view = new ProceduralView();
  private weapon: WeaponId = "pistol";
  private lastEntry: PlayableEntry | null = null;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(PREVIEW_SIZE.w, PREVIEW_SIZE.h, false);
    buildRange(this.scene, { shadows: false });
    this.tpCam.position.set(2.2, 1.5, 4.4);
    this.tpCam.lookAt(0, 0.85, 0);
    this.fpCam.position.set(0, 1.62, 0);
    this.fpCam.rotation.set(0, Math.PI, 0);
    this.fpCam.add(this.view.root);
    this.body.useCamera(this.tpCam);
    this.scene.add(this.clip.root, this.body.root, this.fpCam);
  }

  /** The operator and weapon every card shows. Resolves once the operator's model is in. */
  async configure(operator: OperatorId, weapon: WeaponId | null, fit: WeaponFit): Promise<void> {
    this.weapon = weapon ?? "pistol";
    this.clip.fit = fit;
    this.clip.setWeapon(weapon);
    await loadOperatorArt(operator);
    await this.clip.setOperator(operator);
    this.body.set(null, this.weapon, operator);
    this.view.set(null, this.weapon, operator);
    this.lastEntry = null;
    // let the operative wear its skin before the first still (it swaps on update)
    for (let i = 0; i < 3; i++) this.body.op.update(1 / 60, this.tpCam);
  }

  /** Draws entry at t s into ctx (scaled to fill). */
  draw(entry: PlayableEntry, t: number, ctx: CanvasRenderingContext2D): void {
    const fresh = entry !== this.lastEntry;
    this.lastEntry = entry;
    let camera: THREE.Camera = this.tpCam;
    this.clip.root.visible = this.body.root.visible = false;
    this.view.root.visible = false;
    if (entry.kind === "clip") {
      if (fresh) this.clip.setClip(entry);
      this.clip.root.visible = true;
      this.clip.setTime(t);
    } else if (entry.tp) {
      if (fresh) this.body.set(entry, weaponFor(entry, this.weapon), this.clip.operator ?? "navy");
      this.body.root.visible = true;
      this.body.seek(t);
    } else {
      if (fresh) this.view.set(entry, weaponFor(entry, this.weapon), this.clip.operator ?? "navy");
      this.view.root.visible = true;
      this.view.seek(t);
      camera = this.fpCam;
    }
    this.renderer.render(this.scene, camera);
    ctx.drawImage(this.renderer.domElement, 0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  dispose(): void {
    this.clip.dispose();
    this.renderer.dispose();
  }
}
