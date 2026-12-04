const directionalActions: Record<string, string> = {
  "pad_axis:leftx-": "ui_left",
  "pad_axis:leftx+": "ui_right",
  "pad_axis:lefty-": "ui_up",
  "pad_axis:lefty+": "ui_down",
};

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
}

/** Route controller navigation to the in-game overlay before the same buttons reach gameplay. */
export function handlePadOverlay(binding: string, actions: string[], allowRespawn: boolean): boolean {
  const replay = document.querySelector<HTMLElement>('[data-pad-menu="replay"]');
  const results = document.querySelector<HTMLElement>('[data-pad-menu="results"]');
  const respawn = allowRespawn ? document.querySelector<HTMLElement>('[data-pad-menu="respawn"]:not([hidden])') : null;
  const lobby = allowRespawn ? document.querySelector<HTMLElement>('[data-pad-menu="lobby"]') : null;
  const root = [replay, results, respawn, lobby].find((overlay) => overlay && visible(overlay));
  if (!root || !visible(root)) return false;

  const navigation = actions.find((action) => action.startsWith("ui_")) ?? directionalActions[binding];
  if (!navigation) return false;
  const picker = root.querySelector<HTMLElement>('[data-screen="respawn-operators"]');
  const portrait = root.querySelector<HTMLElement>('[data-item="op-all"]');
  const current = document.activeElement;
  const choices = Array.from((picker ?? root).querySelectorAll<HTMLElement>('button, [role="button"][tabindex], input[data-pad-entry]'))
    .filter((button) => visible(button) && !button.matches(":disabled, [aria-disabled=true]"));
  const index = choices.findIndex((choice) => choice === current);
  if (picker && navigation === "ui_cancel") {
    picker.click();
    portrait?.focus({ preventScroll: true });
    return true;
  }
  const first = !picker && root.dataset.padMenu === "respawn" ? root.querySelector<HTMLElement>('[data-item="spawn"]') : choices[0];
  if (navigation === "ui_accept") {
    (choices[index] ?? first)?.click();
    if (picker && !picker.isConnected) portrait?.focus({ preventScroll: true });
  } else if (navigation === "ui_cancel") {
    (first?.matches(":disabled") ? choices[0] : first)?.focus({ preventScroll: true });
  } else if (choices.length > 0) {
    const step = navigation === "ui_left" || navigation === "ui_up" ? -1 : 1;
    const start = index >= 0 ? index : choices.indexOf(first ?? choices[0]);
    const next = start < 0 ? (step > 0 ? 0 : choices.length - 1) : (start + step + choices.length) % choices.length;
    choices[next].focus({ preventScroll: true });
  }
  return true;
}
