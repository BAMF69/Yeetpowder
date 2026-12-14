import * as THREE from "three";
import type { OperatorId } from "../../net/profile";
import { makeOperative } from "./operative";
import { enableOperatorArt } from "./operatorArt";

/** A disposable renderer confined to the profile card; gameplay's viewmodel is untouched. */
export function operatorPreview(host: HTMLElement, initial: OperatorId, noart: boolean, visible = () => true): { select(id: OperatorId): void; dispose(): void } {
  enableOperatorArt(!noart);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  // Sized to its host box (the icon menus' portrait tiles, the respawn carousel); 320x230 when the box has no size yet.
  const size = () => ({ w: host.clientWidth || 320, h: host.clientHeight || 230 });
  renderer.setSize(size().w, size().h, false); renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
  renderer.domElement.setAttribute("aria-label", "Animated preview of selected operator"); host.append(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 320 / 230, 0.1, 30);
  scene.add(new THREE.HemisphereLight(0xd5eeff, 0x343048, 2.4));
  const light = new THREE.DirectionalLight(0xffffff, 3); light.position.set(2, 4, 4); scene.add(light);
  camera.position.set(0, 0.25, 3.8); camera.lookAt(0, -0.1, 0);
  const op = makeOperative("#6286d9"); op.preferHd(true); op.setOperator(initial); scene.add(op.root);
  // The figure stays hidden until the chosen operator's HD skin is on, so the picker never flashes the low-res model or
  // the code figure first. A skin that cannot load shows the fallback after SKIN_WAIT seconds instead of nothing.
  const SKIN_WAIT = 5;
  let waited = 0;
  op.setPose({ weapon: "pistol", speed: 0, onGround: true, aim: 0, pitch: 0, fling: 0, tumbling: false, dead: false, kneel: 0 });
  let frame = 0, previous = performance.now(), disposed = false;
  const draw = (now: number) => {
    if (disposed) return;
    if (!visible()) { previous = now; frame = requestAnimationFrame(draw); return; }
    const { w, h } = size();
    if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const dt = Math.min((now - previous) / 1000, 0.05);
    op.root.rotation.y = Math.sin(now / 3500) * 0.4; op.update(dt, camera); previous = now;
    waited += dt;
    op.root.visible = op.skinReady() || waited > SKIN_WAIT;
    renderer.render(scene, camera); frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return { select(id) { waited = 0; op.setOperator(id); }, dispose() { disposed = true; cancelAnimationFrame(frame); op.dispose(); renderer.dispose(); renderer.domElement.remove(); } };
}
