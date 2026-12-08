// ---------------------------------------------------------------------------
// portrait.ts
// Purpose : The picker's operator and colour choices, and a live 3D portrait of one operator, shared by the Operator
//           screen, the home screen's operator tile and the respawn screen.
// Usage   : const p = livePortrait(box, "ninja", noart, () => stillOpen); p.get()?.select("robot"); p.get()?.dispose()
// Notes   : The renderer (game/yeet/operatorPreview.ts) loads on demand, so the menus do not pull three in up
//           front. alive() is checked when it arrives: a screen closed meanwhile gets no renderer. No WebGL: a
//           plain figure icon, and the choice still saves.
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-26
// ---------------------------------------------------------------------------
import { baseOf, KIT_IDS, OPERATOR_IDS, withKit, type BaseOperatorId, type OperatorId } from "../net/profile";
import { icon } from "./icons";

/** An operator as the picker's strip shows it: its base, or Vanguard for a retired one. */
export function operatorGroup(id: OperatorId): BaseOperatorId {
  const base = baseOf(id);
  return OPERATOR_IDS.includes(base) ? base : "navy";
}
/** The colour choices for an operator: its own colours first, then each kit. */
export const kitChoices = (id: OperatorId): OperatorId[] => [null, ...KIT_IDS].map((kit) => withKit(operatorGroup(id), kit));
export { OPERATOR_IDS };
export type Preview = { select(id: OperatorId): void; dispose(): void };

export function livePortrait(host: HTMLElement, op: OperatorId, noart: boolean, alive: () => boolean, replaceIcon = false): { get(): Preview | undefined } {
  let preview: Preview | undefined;
  void import("../game/yeet/operatorPreview").then(({ operatorPreview }) => {
    if (!alive()) return;
    preview = operatorPreview(host, op, noart, () => !host.closest(".screen.hidden") && alive());
    if (replaceIcon) host.querySelector("svg")?.remove();
  }).catch(() => { if (alive() && !replaceIcon) host.append(icon("person", "mk-icon")); });
  return { get: () => preview };
}

// ---------------------------------------------------------------------------
// End of portrait.ts
// ---------------------------------------------------------------------------
