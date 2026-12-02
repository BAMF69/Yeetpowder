import * as THREE from "three";
import { TUTORIAL_LEDGE as ledge, TUTORIAL_PAD as pad, TUTORIAL_TARGETS } from "../../core/yeet/tutorial";
import type { QuickTutorial } from "../../core/yeet/tutorial";

/** These markings belong to the tutorial. The underlying Sandbox collision stays the same. */
export function tutorialTargets(scene: THREE.Scene) {
  const boards = new THREE.Group();
  const launch = new THREE.Group();
  const yellow = new THREE.MeshBasicMaterial({ color: "#ffd84a", side: THREE.DoubleSide });
  const cream = new THREE.MeshBasicMaterial({ color: "#fff1db", side: THREE.DoubleSide });
  const ink = new THREE.MeshBasicMaterial({ color: "#29212a", side: THREE.DoubleSide });

  const { radius } = TUTORIAL_TARGETS;
  for (const board of TUTORIAL_TARGETS.boards) {
    const face = new THREE.Group();
    face.position.set(board.x, board.y, board.z);
    face.rotation.y = -Math.PI / 2;
    const rings = [
      [radius, ink], [radius * 0.92, yellow], [radius * 0.66, ink],
      [radius * 0.45, cream], [radius * 0.2, ink],
    ] as const;
    rings.forEach(([r, material], index) => {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 40), material);
      disc.position.z = index * 0.012;
      face.add(disc);
    });
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.14, board.y, 0.14), ink);
    stand.position.set(0, -board.y / 2, -0.1);
    face.add(stand);
    boards.add(face);
  }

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

  const dummyRing = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.14, 40), yellow);
  dummyRing.rotation.y = -Math.PI / 2;
  scene.add(boards, launch, dummyRing);

  return ({ step, boardsVisible }: QuickTutorial, dummy: { pos: { x: number; y: number; z: number }; down: number }) => {
    boards.visible = boardsVisible;
    launch.visible = step === "launch" || step === "dummy" || step === "walls";
    takeoff.visible = step === "launch";
    dummyRing.visible = step === "dummy" && dummy.down === 0;
    dummyRing.position.set(dummy.pos.x + 0.65, dummy.pos.y + 1, dummy.pos.z);
  };
}
