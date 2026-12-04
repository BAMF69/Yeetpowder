import * as THREE from "three";

const CAPACITY = 192;
const LIFE = 0.46;

export class TankGas {
  private readonly positions = new Float32Array(CAPACITY * 3);
  private readonly velocities = new Float32Array(CAPACITY * 3);
  private readonly ages = new Float32Array(CAPACITY).fill(1);
  private next = 0;
  readonly points = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute("position", new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage))
      .setAttribute("age", new THREE.BufferAttribute(this.ages, 1).setUsage(THREE.DynamicDrawUsage)),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        attribute float age;
        varying float fade;
        void main() {
          fade = 1.0 - age;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = clamp((36.0 + age * 125.0) / max(0.2, -p.z), 2.0, 84.0);
        }
      `,
      fragmentShader: `
        varying float fade;
        void main() {
          float r = distance(gl_PointCoord, vec2(0.5)) * 2.0;
          gl_FragColor = vec4(0.78, 0.87, 0.89, (1.0 - smoothstep(0.0, 1.0, r)) * fade * fade * 0.52);
          #include <colorspace_fragment>
        }
      `,
    }),
  );

  constructor() {
    this.points.name = "scenery:tank-gas";
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  emit(at: THREE.Vector3, backwards: THREE.Vector3): void {
    const i = this.next;
    this.next = (i + 1) % CAPACITY;
    at.toArray(this.positions, i * 3);
    this.velocities[i * 3] = backwards.x * 7 + (Math.random() - 0.5) * 1.6;
    this.velocities[i * 3 + 1] = backwards.y * 7 + (Math.random() - 0.5) * 1.6;
    this.velocities[i * 3 + 2] = backwards.z * 7 + (Math.random() - 0.5) * 1.6;
    this.ages[i] = 0;
  }

  update(dt: number): void {
    let live = false;
    for (let i = 0; i < CAPACITY; i++) {
      if (this.ages[i] >= 1) continue;
      this.ages[i] = Math.min(1, this.ages[i] + dt / LIFE);
      live ||= this.ages[i] < 1;
      for (let axis = 0; axis < 3; axis++) this.positions[i * 3 + axis] += this.velocities[i * 3 + axis] * dt;
    }
    this.points.visible = live;
    if (!live) return;
    this.points.geometry.getAttribute("position").needsUpdate = true;
    this.points.geometry.getAttribute("age").needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
