import { boxesNear, moveBody, movingBoxes, rayArena, rayBox, type Arena, type Box } from "./arena";
import type { Level } from "./levels";
import { craneSwivel, sceneryBoxes } from "./scenery";
import { copy, normalize, vec, type Vec3 } from "./vec";

interface PropState {
  offset: Vec3;
  angle: number;
  speed: Vec3;
  active: boolean;
  damage: number;
  owner: number;
  touched: number[];
}

export interface YardState {
  props: Record<number, PropState>;
  holds: { target: number; time: number; fired: boolean }[];
  crane: { cargo: number; next: number; phase: "idle" | "align" | "lift" | "hold" | "drop"; swing?: { from: number; elapsed: number } };
}

type Kind = "crane" | "forklift" | "pressureTank" | "cargo";
const CRANE_SWING_SECONDS = 2.75;
const CRANE_LIFT_SECONDS = 2.25;
const CRANE_LIFT_HEIGHT = 4;
interface YardProp {
  slot: number;
  kind: Kind;
  home: Vec3;
  indices: number[];
  original: Box[];
}

interface Body {
  pos: Vec3;
  dead: boolean;
  code: number;
}

const emptyProp = (): PropState => ({ offset: vec(), angle: 0, speed: vec(), active: false, damage: 0, owner: -1, touched: [] });
const emptyHold = () => ({ target: -1, time: 0, fired: false });
const samePoint = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-6;
const intersects = (a: Box, b: Box) =>
  a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;

function pointDistance(p: Vec3, b: Box): number {
  return Math.hypot(...(["x", "y", "z"] as const).map((axis) => Math.max(0, b.min[axis] - p[axis], p[axis] - b.max[axis])));
}

export class IndustrialYard {
  readonly props: YardProp[] = [];
  state: YardState = { props: {}, holds: [], crane: { cargo: -1, next: 0, phase: "idle" } };
  private readonly cargo: YardProp[];

  constructor(private readonly level: Level) {
    const crane = level.scenery?.find((p) => p.art === "crane");
    if (crane && ["industrial", "industrial-party", "junkyard", "junkyard-party"].includes(level.id)) {
      level.scenery?.forEach((p, slot) => {
        const kind = p.art === "crane" || p.art === "forklift" || p.art === "pressureTank" ? p.art :
          p.craneCargo || (p.art === "boxTruck" && crane && Math.hypot(p.pos.x - crane.pos.x, p.pos.z - crane.pos.z) < 16) ? "cargo" : null;
        if (!kind) return;
        const original = sceneryBoxes(p);
        const indices = original.map((b) => level.arena.boxes.findIndex((a) => a.prop === b.prop && samePoint(a.min, b.min) && samePoint(a.max, b.max)));
        if (indices.some((i) => i < 0)) return;
        this.props.push({ slot, kind, home: p.pos, indices, original });
        this.state.props[slot] = emptyProp();
        if (kind === "forklift" || kind === "pressureTank") indices.forEach((i) => movingBoxes.add(level.arena.boxes[i]));
      });
    }
    this.cargo = this.props.filter((p) => p.kind === "cargo");
  }

  get arena(): Arena { return this.level.arena; }

  restore(state?: YardState): void {
    this.state = state ?? { props: {}, holds: [], crane: { cargo: -1, next: 0, phase: "idle" } };
    for (const p of this.props) {
      this.state.props[p.slot] ??= emptyProp();
      if (p.kind !== "crane") this.sync(p);
    }
  }

  boxIndex(slot: number): number | undefined {
    return this.props.find((p) => p.slot === slot)?.indices[0];
  }

  private posed(p: YardProp, b: Box): Box {
    const { offset, angle } = this.state.props[p.slot];
    const c = Math.cos(angle), s = Math.sin(angle);
    const x = (b.min.x + b.max.x) / 2 - p.home.x, z = (b.min.z + b.max.z) / 2 - p.home.z;
    const mx = p.home.x + offset.x + x * c + z * s, mz = p.home.z + offset.z - x * s + z * c;
    const w = (b.max.x - b.min.x) / 2, d = (b.max.z - b.min.z) / 2;
    const dx = Math.abs(c) * w + Math.abs(s) * d, dz = Math.abs(s) * w + Math.abs(c) * d;
    return { ...b, min: vec(mx - dx, b.min.y + offset.y, mz - dz), max: vec(mx + dx, b.max.y + offset.y, mz + dz) };
  }

  private sync(p: YardProp): void {
    p.indices.forEach((i, n) => {
      const b = this.posed(p, p.original[n]);
      const live = this.arena.boxes[i];
      Object.assign(live.min, b.min);
      Object.assign(live.max, b.max);
    });
  }

  private toggle(p: YardProp, by: number): void {
    const s = this.state.props[p.slot];
    s.damage = 0;
    if (p.kind === "forklift") {
      s.active = !s.active;
      s.owner = by;
      s.touched = [];
      return;
    }
    const c = this.state.crane;
    if (c.phase === "idle" && this.cargo.length) {
      const load = this.cargo[c.next++ % this.cargo.length];
      this.state.props[load.slot].owner = by;
      this.state.props[load.slot].speed.y = 0;
      c.cargo = load.slot;
      c.swing = { from: s.angle, elapsed: 0 };
      c.phase = "align";
    } else if (c.phase === "align") {
      c.cargo = -1;
      delete c.swing;
      c.phase = "idle";
    } else if (c.phase === "hold" || c.phase === "lift") {
      this.state.props[c.cargo].owner = by;
      c.phase = "drop";
    }
  }

  hold(index: number, pos: Vec3, held: boolean, dt: number): boolean {
    if (!this.props.length) return false;
    const h = this.state.holds[index] ??= emptyHold();
    if (!held) { Object.assign(h, emptyHold()); return false; }
    const hand = vec(pos.x, pos.y + 0.9, pos.z);
    let distance = 1.6;
    let target: YardProp | undefined;
    for (const p of this.props) {
      if (p.kind !== "crane" && p.kind !== "forklift") continue;
      for (const i of p.indices) {
        const b = this.arena.boxes[i];
        const d = pointDistance(hand, b);
        if (d >= distance) continue;
        const closest = vec(Math.max(b.min.x, Math.min(hand.x, b.max.x)), Math.max(b.min.y, Math.min(hand.y, b.max.y)),
          Math.max(b.min.z, Math.min(hand.z, b.max.z)));
        if (d > 0 && rayArena(this.arena, hand, normalize(vec(closest.x - hand.x, closest.y - hand.y, closest.z - hand.z)), d) < d - 0.02) continue;
        target = p;
        distance = d;
      }
    }
    if (!target) {
      h.target = -1;
      h.time = 0;
      return false;
    }
    if (h.target !== target.slot) { h.target = target.slot; h.time = 0; }
    h.time += dt;
    if (!h.fired && h.time >= 0.55) {
      h.fired = true;
      this.toggle(target, index);
    }
    return true;
  }

  hitRay(from: Vec3, dir: Vec3, dist: number, damage: number, by: number): void {
    const target = this.props.find((p) => p.kind !== "cargo" && p.indices.some((i) => {
      const b = this.arena.boxes[i];
      return Math.abs(rayBox(from, dir, b.min, b.max) - dist) < 0.02;
    }));
    if (target) this.hit(target, damage, dir, by);
  }

  hitBlast(at: Vec3, radius: number, damage: number, by: number): void {
    for (const p of this.props) {
      if (p.kind === "cargo") continue;
      const b = this.arena.boxes[p.indices[0]];
      const scale = 1 - pointDistance(at, b) / radius;
      if (scale <= 0) continue;
      const dir = normalize(vec((b.min.x + b.max.x) / 2 - at.x, 0, (b.min.z + b.max.z) / 2 - at.z));
      this.hit(p, damage * scale, dir, by);
    }
  }

  private hit(p: YardProp, damage: number, dir: Vec3, by: number): void {
    const s = this.state.props[p.slot];
    if (p.kind === "pressureTank") {
      const heading = Math.hypot(dir.x, dir.z) > 0.1 ? normalize(vec(dir.x, 0, dir.z)) : vec(1, 0, 0);
      s.speed = vec(heading.x * 22, 5 + Math.max(0, dir.y) * 5, heading.z * 22);
      s.active = true;
      s.owner = by;
    } else {
      s.damage += damage;
      if (s.damage >= (p.kind === "crane" ? 100 : 70)) this.toggle(p, by);
    }
  }

  step(dt: number, bodies: Body[], halfWidth: number, height: number,
    impact: (body: Body, dir: Vec3, owner: number, crush: boolean) => void,
    cargoMoved: (box: number, landed: boolean, owner: number) => void): void {
    const crane = this.props.find((p) => p.kind === "crane");
    const craneState = this.state.crane;
    if (crane && craneState.phase === "align") {
      const rig = this.level.scenery![crane.slot], load = this.level.scenery![craneState.cargo];
      const pivot = craneSwivel(rig), state = this.state.props[crane.slot];
      const target = Math.atan2(load.pos.z - pivot.z, pivot.x - load.pos.x) - rig.quarter * Math.PI / 2;
      const swing = craneState.swing ??= { from: state.angle, elapsed: 0 };
      swing.elapsed += dt;
      const progress = Math.min(1, swing.elapsed / CRANE_SWING_SECONDS);
      const eased = progress * progress * (3 - 2 * progress);
      const diff = Math.atan2(Math.sin(target - swing.from), Math.cos(target - swing.from));
      state.angle = swing.from + diff * eased;
      if (progress === 1) {
        delete craneState.swing;
        craneState.phase = "lift";
      }
    }
    for (const p of this.props) {
      const s = this.state.props[p.slot], c = this.state.crane;
      const previous = this.arena.boxes[p.indices[0]];
      const oldTop = Math.max(...p.indices.map((i) => this.arena.boxes[i].max.y));
      const oldBase = previous.min.y;
      let landed = false;
      if (p.kind === "cargo" && c.cargo === p.slot) {
        if (c.phase === "hold" || c.phase === "align") continue;
        if (c.phase === "lift") {
          s.offset.y = Math.min(CRANE_LIFT_HEIGHT, s.offset.y + CRANE_LIFT_HEIGHT / CRANE_LIFT_SECONDS * dt);
          if (s.offset.y === CRANE_LIFT_HEIGHT) c.phase = "hold";
        } else {
          s.speed.y -= 26 * dt;
          s.offset.y = Math.max(0, s.offset.y + s.speed.y * dt);
          landed = s.offset.y === 0;
        }
      } else if (p.kind === "forklift" && s.active) {
        const angle = s.angle + 4.3 * dt;
        const before = { angle: s.angle, offset: s.offset };
        s.angle = angle % (2 * Math.PI);
        s.offset = vec(0.85 * (Math.cos(angle) - 1), 0, -0.85 * Math.sin(angle));
        const blocked = p.original.some((b) => {
          const next = this.posed(p, b);
          return boxesNear(this.arena, next.min.x, next.min.z, next.max.x, next.max.z)
            .some((other) => !p.indices.some((i) => this.arena.boxes[i] === other) && intersects(next, other));
        });
        if (blocked) Object.assign(s, before);
      } else if (p.kind === "pressureTank" && s.active) {
        const start = vec(p.home.x + s.offset.x, p.home.y + s.offset.y, p.home.z + s.offset.z);
        const before = copy(s.speed);
        s.speed.y -= 10 * dt;
        moveBody(this.arena, start, s.speed, dt, 0.262, 1.05, previous);
        if (s.speed.x === 0) s.speed.x = -before.x * 0.92;
        if (s.speed.z === 0) s.speed.z = -before.z * 0.92;
        if (s.speed.y === 0) s.speed.y = before.y <= 0 ? Math.max(4, -before.y * 0.85) : -before.y * 0.85;
        const flat = Math.hypot(s.speed.x, s.speed.z);
        if (flat > 0 && flat < 15) { s.speed.x *= 15 / flat; s.speed.z *= 15 / flat; }
        s.offset = vec(start.x - p.home.x, start.y - p.home.y, start.z - p.home.z);
      } else continue;

      this.sync(p);
      if (p.kind === "cargo") {
        const dy = previous.min.y - oldBase;
        cargoMoved(p.indices[0], false, s.owner);
        for (const body of bodies) {
          if (body.dead || body.pos.x + halfWidth <= previous.min.x || body.pos.x - halfWidth >= previous.max.x ||
              body.pos.z + halfWidth <= previous.min.z || body.pos.z - halfWidth >= previous.max.z) continue;
          if (Math.abs(body.pos.y - oldTop) < 0.06) body.pos.y += dy;
          else if (dy < 0 && body.pos.y < oldBase && body.pos.y + height >= previous.min.y) {
            impact(body, vec(0, 0, 0), s.owner, true);
          }
        }
        if (landed) {
          cargoMoved(p.indices[0], true, s.owner);
          c.cargo = -1;
          c.phase = "idle";
        }
        continue;
      }

      const touching: number[] = [];
      for (const body of bodies) {
        if (body.dead) continue;
        const { x, y, z } = body.pos;
        const bounds: Box = { kind: "block", min: vec(x - halfWidth, y, z - halfWidth), max: vec(x + halfWidth, y + height, z + halfWidth) };
        if (!p.indices.some((i) => intersects(bounds, this.arena.boxes[i]))) continue;
        touching.push(body.code);
        if (s.touched.includes(body.code)) continue;
        const dir = normalize(vec(x - p.home.x - s.offset.x, 0, z - p.home.z - s.offset.z));
        impact(body, dir, s.owner, false);
        if (p.kind === "pressureTank") {
          const approach = Math.max(0, s.speed.x * dir.x + s.speed.z * dir.z);
          s.speed.x -= 2 * approach * dir.x;
          s.speed.z -= 2 * approach * dir.z;
          s.speed.y = Math.max(s.speed.y, 4);
        }
      }
      s.touched = touching;
    }
  }
}
