import { padFrame, type CouchFrame } from "../core/yeet/couch";
import { NO_INPUT } from "../core/yeet/sim";
import { TUNING, weaponInputSlot } from "../core/yeet/tuning";
import { shell } from "../shell/app";
import { FpsInput } from "./fpsInput";

export class CouchControls {
  private keys = new Set<string>();
  private jump = false;
  private readonly fps: FpsInput;
  private old: boolean[][] = [];
  private sprint: boolean[] = [];
  private readonly down = (e: KeyboardEvent) => { this.keys.add(e.code); if (e.code === "Space" && !e.repeat) this.jump = true; };
  private readonly up = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private readonly blur = () => { this.keys.clear(); this.jump = false; };
  private readonly lock = () => this.fps.lock();
  /** Clicks on the mouse seat's respawn badge, folded into its next frame as the keys they stand for. */
  private clicked = { reload: false, cycle: 0 };
  constructor(private readonly canvas: HTMLElement, readonly keyboard: boolean) {
    this.fps = new FpsInput(canvas);
    window.addEventListener("keydown", this.down); window.addEventListener("keyup", this.up); window.addEventListener("blur", this.blur);
    if (keyboard) canvas.addEventListener("click", this.lock);
  }
  /**
   * The keyboard seat clicked its respawn badge (playtest 2026-12-08): spawn is Space (and takes the mouse back),
   * auto is R, prev / next are the wheel. The world reads them in the next take() as if pressed.
   */
  press(action: "spawn" | "auto" | "prev" | "next"): void {
    if (action === "spawn") { this.jump = true; this.fps.lock(); }
    else if (action === "auto") this.clicked.reload = true;
    else this.clicked.cycle = action === "prev" ? -1 : 1;
  }
  /** Knocked out on mouse and keyboard: free the cursor so the badge can be clicked. */
  freeMouse(): void { this.fps.unlock(); }
  onPause(): void {
    this.blur();
    this.fps.clear();
    this.fps.unlock();
    this.sprint.fill(false);
  }
  take(count: number, dt: number, alive: (slot: number) => boolean): { frame: CouchFrame; connected: boolean }[] {
    const pads = Array.from(navigator.getGamepads?.() ?? []);
    const f = this.fps.take();
    return Array.from({ length: count }, (_, slot) => {
      if (slot === 0 && this.keyboard) {
        const frame: CouchFrame = { input: { ...NO_INPUT,
          moveX: Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA")), moveZ: Number(this.keys.has("KeyW")) - Number(this.keys.has("KeyS")),
          jump: this.jump, sprint: f.sprintHeld, firePressed: f.firePressed, fireHeld: f.fireHeld, aiming: f.aimHeld || f.aimedFirePressed,
          select: weaponInputSlot(f.select), reload: f.reload || this.clicked.reload, heal: f.heal, slash: f.slash, slashHeld: f.slashHeld },
          dYaw: -f.dx * TUNING.mouseSensitivity, dPitch: -f.dy * TUNING.mouseSensitivity, cycle: this.clicked.cycle || f.cycle, pause: false };
        this.jump = false; this.clicked = { reload: false, cycle: 0 }; return { frame, connected: true };
      }
      const index = slot - Number(this.keyboard), pad = pads[index]?.connected ? pads[index] : null;
      const { stick_sensitivity, deadzone, invert_y } = shell.settings.input;
      const frame = padFrame(pad, this.old[index] ?? [], dt, this.sprint[index], stick_sensitivity, deadzone, invert_y);
      this.sprint[index] = frame.input.sprint = alive(slot) && frame.input.sprint;
      this.old[index] = pad?.buttons.map((b) => b.pressed || b.value > 0.5) ?? [];
      return { frame, connected: !!pad };
    });
  }
  dispose(): void {
    this.fps.dispose(); this.canvas.removeEventListener("click", this.lock);
    window.removeEventListener("keydown", this.down); window.removeEventListener("keyup", this.up); window.removeEventListener("blur", this.blur);
  }
}
