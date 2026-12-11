// ---------------------------------------------------------------------------
// dummyViews.ts
// Purpose : Draws a room's target dummies on a shared screen (ArenaWorld: couch, split screen, TV, spectator).
//           Same poses as YeetWorld's single view: knocked head over heels, lying when down, blinking before
//           the respawn, red glow before a Fight Back shot.
// Usage   : const dummies = new DummyViews(scene);  each frame: dummies.update(dt, sim.dummies, camera)
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import * as THREE from "three";
import type { DummyState } from "../../core/yeet/sim";
import { makeDummy, makeStars, PIVOT, type DummyFigure, type Stars } from "./figures";

const SUITS = ["#e53935", "#1e88e5", "#fdd835", "#43a047", "#8e24aa", "#fb8c00"];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

export class DummyViews {
  private readonly views: { fig: DummyFigure; stars: Stars; quat: THREE.Quaternion }[] = [];
  private time = 0;
  constructor(private readonly scene: THREE.Scene) {}

  update(dt: number, dummies: readonly DummyState[], camera: THREE.Camera): void {
    this.time += dt;
    const axis = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Quaternion();
    for (let i = this.views.length; i < dummies.length; i++) this.add(i, dummies[i].face);
    this.views.forEach((v, i) => {
      const d = dummies[i];
      if (!d) { v.fig.root.visible = false; return; }
      v.fig.root.position.set(d.pos.x, d.pos.y + PIVOT, d.pos.z);
      if (!d.onGround || Math.abs(d.tumble) > 1.5) {
        // tumble about the axis across the direction of travel
        axis.set(d.vel.z, 0, -d.vel.x);
        if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
        v.quat.premultiply(q.setFromAxisAngle(axis.normalize(), d.tumble * dt));
      } else {
        up.setFromAxisAngle(Y_AXIS, d.face + Math.PI);
        if (d.down > 0) up.multiply(LYING);
        v.quat.slerp(up, 1 - Math.exp(-10 * dt));
      }
      v.fig.root.quaternion.copy(v.quat);
      v.fig.setHp(d.down > 0 ? 0 : 1);
      v.fig.setAlert(d.aiming > 0 ? 1 : 0);
      v.fig.update(dt, camera);
      v.stars.update(dt, d.stun > 0 && d.down === 0);
      v.stars.root.quaternion.copy(v.quat).invert(); // stars stay level over the head
      v.fig.root.visible = !(d.down > 0 && d.down < 0.4 && Math.floor(this.time * 20) % 2 === 0); // blink before respawn
    });
  }

  private add(i: number, face: number): void {
    const fig = makeDummy(SUITS[i % SUITS.length]);
    const stars = makeStars();
    stars.root.position.y = 1.85 - PIVOT;
    fig.root.add(stars.root);
    this.scene.add(fig.root);
    this.views.push({ fig, stars, quat: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, face + Math.PI) });
  }
}

// ---------------------------------------------------------------------------
// End of dummyViews.ts
// ---------------------------------------------------------------------------
