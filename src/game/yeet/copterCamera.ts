import { rayArena, type Arena } from "../../core/yeet/arena";
import type { PlayerState } from "../../core/yeet/sim";
import { aimDir, len, normalize, vec } from "../../core/yeet/vec";

const FLIGHT = { rise: 3, back: 6, up: 1.6, blend: 0.45, hideBody: 2 };

export class CopterCamera {
  blend = 0;
  private groundY: number | undefined;

  reset(): void {
    this.blend = 0;
    this.groundY = undefined;
  }

  update(player: PlayerState, dt: number, disabled: boolean): void {
    if (player.onGround || player.dead > 0 || this.groundY === undefined) this.groundY = player.pos.y;
    const fly = !disabled && player.weapon === "copter" && player.dead === 0 && !player.onGround && player.pos.y - this.groundY > FLIGHT.rise;
    this.blend = Math.max(0, Math.min(1, this.blend + (fly ? dt : -dt) / FLIGHT.blend));
  }

  place(camera: import("three").PerspectiveCamera, arena: Arena, player: PlayerState): boolean {
    const aim = aimDir(player.yaw, player.pitch);
    const mid = vec(player.pos.x, player.pos.y + 1, player.pos.z);
    const offset = vec(-aim.x * FLIGHT.back, -aim.y * FLIGHT.back + FLIGHT.up, -aim.z * FLIGHT.back);
    const full = len(offset);
    const direction = normalize(offset);
    const distance = Math.max(0.5, Math.min(full, rayArena(arena, mid, direction, full) - 0.3));
    const eased = this.blend * this.blend * (3 - 2 * this.blend);
    camera.position.x += (mid.x + direction.x * distance - camera.position.x) * eased;
    camera.position.y += (mid.y + direction.y * distance - camera.position.y) * eased;
    camera.position.z += (mid.z + direction.z * distance - camera.position.z) * eased;
    return distance >= FLIGHT.hideBody;
  }
}

export function drawnCameraArena(arena: Arena): Arena {
  return { dummySpawns: arena.dummySpawns, boxes: arena.boxes.map((box) => box.kind === "wall" && box.drawTop !== undefined
    ? { ...box, max: { ...box.max, y: Math.min(box.max.y, box.drawTop) } } : box) };
}
