import { glyphName, glyphSet, promptBinding } from "../../core/bindings";
import type { QuickTutorial, TutorialStep } from "../../core/yeet/tutorial";
import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import type { Shell } from "../../shell/app";
import { glyphText } from "../../shell/ui";

const controls = {
  fire: ["mouse:left", "pad:r2", "FIRE"],
  slash: ["key:f", "pad:west", "SLASH"],
  aim: ["mouse:right", "pad:l2", "AIM"],
  heal: ["key:v", "pad:north", "+"],
  look: ["mouse", "pad_axis:righty+", "right-side drag"],
  move: ["", "pad_axis:leftx+", "move stick"],
} as const;

export function tutorialPrompt(shell: Shell, tutorial: QuickTutorial, opts: {
  step: TutorialStep; touch: boolean; weapon: WeaponId; latched: boolean;
  hooked: boolean; shakeStatus?: "off" | "unavailable" | "pending"; demo: boolean;
}): { text: string; voice: string[] } {
  const { i18n, input, settings } = shell;
  const pad = input.lastDevice.startsWith("pad");
  const set = pad ? glyphSet(settings.input.glyphs === "keyboard" ? "auto" : settings.input.glyphs, input.lastDevice) : "keyboard";
  const touch = opts.touch && !pad;
  const label = (control: keyof typeof controls) => {
    const [key, button, screen] = controls[control];
    if (touch) return control === "look" || control === "move" ? i18n.t(`tutorial.touch_${control}`) : screen;
    if (!pad && (control === "fire" || control === "aim")) return i18n.t(`tutorial.mouse_${control}`);
    if (!pad && control === "look") return i18n.t("tutorial.mouse");
    if (!pad && control === "move") return ["move_left", "move_right"]
      .map((action) => glyphText(i18n, glyphName(set, promptBinding(settings.input.bindings, action, set)))).join(" / ");
    return glyphText(i18n, glyphName(set, pad ? button : key));
  };
  const wanted = opts.step === "pistol" || opts.step === "pistol-aim" ? "pistol"
    : opts.step === "launch" || opts.step === "dummy" ? "shotgun"
      : opts.step !== tutorial.step ? null : tutorial.station;
  const weapon = wanted ? TUNING.weapons[wanted].name : "";
  const equipKey = wanted ? `key:${TUNING.weaponOrder.indexOf(wanted) + 1}` : "";
  const fire = label("fire");
  const aim = label("aim");
  const shortcut = glyphText(i18n, glyphName(set, equipKey));
  const equip = touch ? i18n.t("tutorial.picker") : pad ? i18n.t("tutorial.bumpers") : i18n.t("tutorial.wheel", { shortcut });
  let step: string = opts.step;
  if (opts.step === tutorial.step && opts.shakeStatus && opts.shakeStatus !== "pending") step = `shake_${opts.shakeStatus}`;
  else if (step !== "pistol" && step !== "launch" && wanted && opts.weapon !== wanted) step = "equip";
  else if (step === "recovery-demo" && opts.demo) step = "demo_running";
  else if (step === "reaper-hook" && opts.hooked) step = "reaper-drag";
  else if (step === "pistol" && (touch || pad)) step = "pistol_bound";
  else if (step === "sakura-ultra" && touch && opts.latched) step = "sakura-tap-release";
  const text = i18n.t(`tutorial.${step}`, {
    fire, aim, shoot: pad || touch ? i18n.t(touch ? "tutorial.tap" : "tutorial.press", { input: fire }) : i18n.t("tutorial.mouse_shoot"),
    aimAction: i18n.t(touch ? "tutorial.tap" : "tutorial.hold", { input: aim }),
    weapon, equip,
    look: label("look"), move: label("move"), slash: label("slash"), heal: label("heal"),
  });
  const voice = [step === "pistol_bound" ? "pistol" : step === "equip" ? `equip-${wanted === "pistol" ? "pea-pistol" : wanted === "axe" ? "kaboomerax" : wanted}` : step];
  if (step === "intro") return { text: `${text}\n${i18n.t("tutorial.board_intro")}`, voice: [] };
  if (step === "health-pickup") return { text: `${text}\n${i18n.t("tutorial.health_pickup_hint")}`, voice };
  if (opts.step === tutorial.step && tutorial.readingBoard && step !== "demo_running") {
    const projectile = "projectile" in TUNING.weapons[opts.weapon];
    const footer = projectile ? "board_axe" : opts.shakeStatus === "pending" ? "shake_pending" : "board_shoot";
    return { text: `${text}\n${i18n.t(`tutorial.${footer}`, {
      equip: touch ? i18n.t("tutorial.picker") : pad ? i18n.t("tutorial.bumpers") : i18n.t("tutorial.wheel", { shortcut: "2" }),
    })}`, voice: [...voice, footer] };
  }
  return { text, voice };
}
