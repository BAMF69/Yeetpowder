import * as THREE from "three";
import type { TutorialBoard } from "../../core/yeet/tutorial";

const WIDTH = 1024;
const HEIGHT = 384;
const INK = "#21141e";
const PINK = "#ff56b1";
const CREAM = "#fff0f8";

function wrap(ctx: CanvasRenderingContext2D, text: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > WIDTH - 112) { lines.push(line); line = word; }
    else line = next;
  }
  return [...lines, line];
}

/** A sign is anchored at the start of its drill. Its visual plane matches the simulation's hit test. */
export class TutorialBillboard {
  private readonly canvas = document.createElement("canvas");
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  private readonly face = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }),
  );
  private readonly shards: THREE.Mesh[];
  private shown: TutorialBoard | null = null;
  private text = "";
  private age = Infinity;

  constructor(scene: THREE.Scene) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.face.visible = false;
    const back = new THREE.Mesh(this.face.geometry, this.face.material);
    back.rotation.y = Math.PI;
    back.position.z = -0.002;
    this.face.add(back);
    const fragment = new THREE.PlaneGeometry();
    const pink = new THREE.MeshBasicMaterial({ color: PINK, side: THREE.DoubleSide });
    const dark = new THREE.MeshBasicMaterial({ color: "#6b3155", side: THREE.DoubleSide });
    this.shards = Array.from({ length: 8 }, (_, i) => new THREE.Mesh(fragment, i % 3 === 0 ? dark : pink));
    for (const shard of this.shards) shard.visible = false;
    scene.add(this.face, ...this.shards);
  }

  show(board: TutorialBoard | null, text = ""): void {
    this.face.visible = !!board && this.age >= 0.18;
    if (!board) return;
    if (this.shown !== board) {
      this.shown = board;
      this.face.position.set(board.center.x, board.center.y, board.center.z);
      this.face.rotation.set(board.pitch, board.yaw, 0, "YXZ");
      this.face.scale.set(board.width, board.height, 1);
      this.face.updateMatrixWorld();
    }
    if (text === this.text) return;
    this.text = text;
    const ctx = this.canvas.getContext("2d")!;
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = PINK;
    ctx.lineWidth = 12;
    ctx.strokeRect(9, 9, WIDTH - 18, HEIGHT - 18);
    const [copy, hint] = text.split("\n");
    let size = 66;
    let lines: string[];
    do {
      ctx.font = `700 ${size}px system-ui`;
      lines = wrap(ctx, copy);
      if (lines.length <= (hint ? 3 : 4) || size <= 40) break;
      size -= 4;
    } while (true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = CREAM;
    const spacing = size * 1.16;
    lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, (hint ? 153 : 192) + (i - (lines.length - 1) / 2) * spacing));
    if (hint) {
      ctx.font = "800 42px system-ui";
      ctx.fillStyle = PINK;
      ctx.fillText(hint, WIDTH / 2, 307, WIDTH - 94);
    }
    this.texture.needsUpdate = true;
  }

  break(): void {
    if (!this.shown || !this.face.visible) return;
    this.age = 0;
    const board = this.shown;
    this.shards.forEach((shard, i) => {
      shard.position.set((i % 4 - 1.5) / 4, i < 4 ? 0.24 : -0.24, 0);
      this.face.localToWorld(shard.position);
      shard.quaternion.copy(this.face.quaternion);
      shard.scale.set(board.width * 0.21, board.height * 0.39, 1);
      shard.visible = true;
    });
    this.face.visible = false;
  }

  update(dt: number): void {
    if (this.age >= 0.45) return;
    this.age += dt;
    this.shards.forEach((shard, i) => {
      shard.visible = this.age < 0.45;
      shard.translateX((i % 4 - 1.5) * 3 * dt);
      shard.position.y += ((i < 4 ? 3 : 1) - this.age * 14) * dt;
      shard.rotateY((i % 2 ? 6 : -6) * dt);
      shard.rotateZ((i % 4 - 1.5) * 2 * dt);
    });
  }
}
