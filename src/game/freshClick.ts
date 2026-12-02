/** Ignore a click that lands on an exit button added while a touch was already down. */
export function requireFreshClick(button: HTMLButtonElement): void {
  let down = false;
  button.addEventListener("pointerdown", (event) => { down = event.button === 0; });
  button.addEventListener("pointercancel", () => { down = false; });
  button.addEventListener("click", (event) => {
    if (event.detail !== 0 && !down) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    down = false;
  }, true);
}
