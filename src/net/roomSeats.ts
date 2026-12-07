export const DISPLAY_CHOICES = ["device", "shared", "both"] as const;
export type SeatDisplay = (typeof DISPLAY_CHOICES)[number];
export const INPUT_CHOICES = ["auto", "keyboard", "gamepad", "touch"] as const;
export type SeatInput = (typeof INPUT_CHOICES)[number];
export const DISPLAY_LABEL: Record<SeatDisplay, string> = {
  device: "My device", shared: "Shared screen", both: "Both",
};
export const INPUT_LABEL: Record<SeatInput, string> = {
  auto: "Auto", keyboard: "Keyboard + mouse", gamepad: "Gamepad", touch: "Touch",
};

export function seatDisplay(value: unknown): SeatDisplay {
  return value === "shared" || value === "both" ? value : "device";
}

export function seatInput(value: unknown): SeatInput {
  return value === "keyboard" || value === "gamepad" || value === "touch" ? value : "auto";
}

export function displayedSeats(present: readonly boolean[], displays: readonly SeatDisplay[] = []): number[] {
  return present.flatMap((human, seat) => human && displays[seat] !== undefined && displays[seat] !== "device" ? [seat] : []);
}
