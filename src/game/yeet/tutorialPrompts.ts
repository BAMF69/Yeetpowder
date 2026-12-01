import { glyphName, glyphSet, promptBinding } from "../../core/bindings";
import type { QuickTutorial } from "../../core/yeet/tutorial";
import type { Shell } from "../../shell/app";
import { glyphText } from "../../shell/ui";

const controls = {
  fire: ["mouse:left", "pad:r2", "FIRE"],
  reload: ["key:r", "pad:west", "RELOAD"],
  slash: ["key:f", "pad:north", "SLASH"],
  aim: ["mouse:right", "pad:l2", "AIM"],
  equip: ["key:2", "pad:r1", "BOOMSTICK"],
  look: ["mouse", "pad_axis:righty+", "right-side drag"],
  move: ["", "pad_axis:leftx+", "move stick"],
} as const;

export function tutorialPrompt(shell: Shell, tutorial: QuickTutorial, opts: {
  touch: boolean; boomstick: boolean; settling: boolean; stance: boolean; dashed: boolean; latched: boolean;
  hooked: boolean; shakeStatus?: "off" | "unavailable"; demo: boolean;
}): string {
  const { i18n, input, settings } = shell;
  const pad = input.lastDevice.startsWith("pad");
  const set = pad ? glyphSet(settings.input.glyphs === "keyboard" ? "auto" : settings.input.glyphs, input.lastDevice) : "keyboard";
  const touch = opts.touch && !pad;
  const label = (control: keyof typeof controls) => {
    const [key, button, screen] = controls[control];
    if (touch) return control === "look" || control === "move" ? i18n.t(`tutorial.touch_${control}`) : screen;
    if (!pad && control === "look") return i18n.t("tutorial.mouse");
    if (!pad && control === "move") return ["move_left", "move_right"]
      .map((action) => glyphText(i18n, glyphName(set, promptBinding(settings.input.bindings, action, set)))).join(" / ");
    return glyphText(i18n, glyphName(set, pad ? button : key));
  };
  let step: string = tutorial.step;
  if (opts.settling) step = "success";
  else if (opts.shakeStatus) step = `shake_${opts.shakeStatus}`;
  else if (step === "launch" && !opts.boomstick) step = "equip";
  else if (step === "recovery" && opts.demo) step = "demo_running";
  else if (step === "sakura-ultra" && opts.stance) {
    const latched = touch && opts.latched;
    if (opts.dashed) step = latched ? "sakura-tap-release" : "sakura-release";
    else step = latched ? "sakura-dash-latched" : "sakura-dash";
  }
  else if (step === "reaper-hook" && opts.hooked) step = "reaper-drag";
  return i18n.t(`tutorial.${step}`, {
    fire: label("fire"), equip: label("equip"), look: label("look"), move: label("move"),
    slash: label("slash"), aim: label("aim"), reload: label("reload"),
  });
}
