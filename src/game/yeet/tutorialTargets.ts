import * as THREE from "three";
import { TUTORIAL_LEDGE as ledge, TUTORIAL_PAD as pad } from "../../core/yeet/tutorial";
import type { QuickTutorial } from "../../core/yeet/tutorial";

/** These markings belong to the tutorial. The underlying Sandbox collision stays the same. */
export function tutorialTargets(scene: THREE.Scene) {
  const launch = new THREE.Group();
  const yellow = new THREE.MeshBasicMaterial({ color: "#ffd84a", side: THREE.DoubleSide });

  const width = ledge.south - ledge.north;
  const depth = ledge.east - ledge.west;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, width - 0.08), yellow);
  edge.position.set(ledge.east, ledge.height - 0.02, (ledge.north + ledge.south) / 2);
  launch.add(edge);
  for (const z of [ledge.north, ledge.south]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(depth - 0.08, 0.18, 0.18), yellow);
    side.position.set((ledge.west + ledge.east) / 2, ledge.height - 0.02, z);
    launch.add(side);
  }

  // The arrow is in the floor-shot sightline and points back to the lit rim.
  const arrow = new THREE.Shape();
  arrow.moveTo(-1.45, 0);
  arrow.lineTo(-0.45, 0.68);
  arrow.lineTo(-0.45, 0.26);
  arrow.lineTo(1.15, 0.26);
  arrow.lineTo(1.15, -0.26);
  arrow.lineTo(-0.45, -0.26);
  arrow.lineTo(-0.45, -0.68);
  arrow.closePath();
  const takeoff = new THREE.Mesh(new THREE.ShapeGeometry(arrow), yellow);
  takeoff.rotation.x = -Math.PI / 2;
  takeoff.position.set(pad.x + 0.6, 0.025, pad.z);
  launch.add(takeoff);
  const standRing = new THREE.Mesh(new THREE.RingGeometry(1.65, 1.76, 48), yellow);
  standRing.rotation.x = -Math.PI / 2;
  standRing.position.set(pad.x + 0.6, 0.035, pad.z);
  const aimDot = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24), new THREE.MeshBasicMaterial({ color: "#fff1db" }));
  aimDot.rotation.x = -Math.PI / 2;
  aimDot.position.set(pad.x + 0.41, 0.035, pad.z);
  const aimBorder = new THREE.Mesh(new THREE.CircleGeometry(0.115, 24), new THREE.MeshBasicMaterial({ color: "#29212a" }));
  aimBorder.rotation.x = -Math.PI / 2;
  aimBorder.position.set(pad.x + 0.41, 0.031, pad.z);
  launch.add(standRing, aimBorder, aimDot);

  const dummyRing = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.14, 40), yellow);
  dummyRing.rotation.y = -Math.PI / 2;
  const recoveryRing = new THREE.Mesh(new THREE.RingGeometry(0.77, 0.85, 40),
    new THREE.MeshBasicMaterial({ color: "#ff56b1", side: THREE.DoubleSide }));
  recoveryRing.rotation.x = -Math.PI / 2;
  recoveryRing.position.set(-14, ledge.height + 0.035, -15.5);
  scene.add(launch, dummyRing, recoveryRing);

  return ({ step }: QuickTutorial, dummy: { pos: { x: number; y: number; z: number }; down: number }) => {
    launch.visible = step !== "intro" && step !== "pistol" && step !== "pistol-aim";
    dummyRing.visible = step === "dummy" && dummy.down === 0;
    recoveryRing.visible = step === "recovery-demo";
    dummyRing.position.set(dummy.pos.x + 0.65, dummy.pos.y + 1, dummy.pos.z);
  };
}
