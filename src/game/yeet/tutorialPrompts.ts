import { glyphName, glyphSet, promptBinding } from "../../core/bindings";
import type { QuickTutorial } from "../../core/yeet/tutorial";
import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import type { Shell } from "../../shell/app";
import { glyphText } from "../../shell/ui";

const controls = {
  fire: ["mouse:left", "pad:r2", "FIRE"],
  slash: ["key:f", "pad:north", "SLASH"],
  aim: ["mouse:right", "pad:l2", "AIM"],
  look: ["mouse", "pad_axis:righty+", "right-side drag"],
  move: ["", "pad_axis:leftx+", "move stick"],
} as const;

export function tutorialPrompt(shell: Shell, tutorial: QuickTutorial, opts: {
  touch: boolean; weapon: WeaponId; settling: boolean; stance: boolean; dashed: boolean; latched: boolean;
  hooked: boolean; shakeStatus?: "off" | "unavailable"; demo: boolean;
}): string {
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
  const wanted = tutorial.step === "pistol" || tutorial.step === "pistol-aim" ? "pistol"
    : tutorial.step === "launch" || tutorial.step === "dummy" ? "shotgun"
      : tutorial.isPractice() ? null : tutorial.station;
  const weapon = wanted ? TUNING.weapons[wanted].name : "";
  const equipKey = wanted ? `key:${TUNING.weaponOrder.indexOf(wanted) + 1}` : "";
  const fire = label("fire");
  const aim = label("aim");
  let step: string = tutorial.step;
  if (opts.settling) step = "success";
  else if (opts.shakeStatus) step = `shake_${opts.shakeStatus}`;
  else if (wanted && opts.weapon !== wanted) step = touch ? "equip_touch" : "equip";
  else if (step === "recovery" && opts.demo) step = "demo_running";
  else if (step === "sakura-ultra" && opts.stance) {
    const latched = touch && opts.latched;
    if (opts.dashed) step = latched ? "sakura-tap-release" : "sakura-release";
    else step = latched ? "sakura-dash-latched" : "sakura-dash";
  }
  else if (step === "reaper-hook" && opts.hooked) step = "reaper-drag";
  const text = i18n.t(`tutorial.${step}`, {
    fire, aim, shoot: pad || touch ? i18n.t(touch ? "tutorial.tap" : "tutorial.press", { input: fire }) : i18n.t("tutorial.mouse_shoot"),
    aimAction: i18n.t(touch ? "tutorial.tap" : "tutorial.hold", { input: aim }),
    weapon, equip: glyphText(i18n, glyphName(set, pad ? "pad:r1" : equipKey)),
    look: label("look"), move: label("move"), slash: label("slash"),
  });
  if (step === "intro") return `${text}\n${i18n.t("tutorial.board_intro")}`;
  if (tutorial.readingBoard && !opts.settling && step !== "demo_running") {
    return `${text}\n${i18n.t(opts.weapon === "axe" ? "tutorial.board_axe" : "tutorial.board_shoot")}`;
  }
  return text;
}
