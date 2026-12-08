import lanHosts from "virtual:lan-hosts";
import { DISPLAY_CHOICES, DISPLAY_LABEL, INPUT_CHOICES, INPUT_LABEL, type SeatDisplay } from "../../net/roomSeats";
import { joinBase } from "../../net/tvCouch";
import type { PartySession } from "./partySession";

export function roomInvite(code: string, lan: boolean, purpose: "join" | "controller" | "display" = "join"): string {
  const { base } = joinBase(location.href, lanHosts);
  const link = new URL(base);
  link.searchParams.set("online", "1");
  link.searchParams.set("room", code);
  if (lan) link.searchParams.set("lan", "1");
  if (purpose === "controller") link.searchParams.set("controller", "1");
  if (purpose === "display") {
    link.searchParams.set("spectate", "1");
    link.searchParams.set("shared", "1");
  } else link.searchParams.set("choose", "1");
  return link.href;
}

/**
 * "Show my view on" with its Apply button (playtest 2026-12-08: choosing from the list alone seemed to do nothing).
 * `picked` remembers a choice not yet applied, for panels that are rebuilt while it is open.
 */
export function viewChoice(selected: SeatDisplay, picked: (v: SeatDisplay) => void, apply: (v: SeatDisplay) => void): HTMLElement {
  const row = document.createElement("label"), title = document.createElement("span"), controls = document.createElement("span");
  const select = document.createElement("select"), button = document.createElement("button");
  title.textContent = "Show my view on";
  for (const value of DISPLAY_CHOICES) select.add(new Option(DISPLAY_LABEL[value], value));
  select.value = selected;
  select.addEventListener("change", () => picked(select.value as SeatDisplay));
  button.type = "button"; button.textContent = "Apply";
  button.addEventListener("click", (e) => {
    e.preventDefault();
    apply(select.value as SeatDisplay);
    button.textContent = "Applied";
    window.setTimeout(() => { button.textContent = "Apply"; }, 1500);
  });
  controls.className = "room-view-choice";
  controls.append(select, button);
  row.append(title, controls);
  return row;
}

/** A controller leaving the shared screen to play on its own: the join link of the match, joining at once. */
export function ownViewLink(room: string, display: SeatDisplay): string {
  const link = new URL(roomInvite(room, false));
  link.searchParams.delete("choose");
  link.searchParams.set("display", display);
  return link.href;
}

export function roomPreferences(session: PartySession): HTMLElement {
  const group = document.createElement("div");
  group.className = "room-prefs";
  function add<T extends string>(label: string, values: readonly T[], labels: Record<T, string>, selected: T, change: (v: T) => void): void {
    const row = document.createElement("label"), title = document.createElement("span"), select = document.createElement("select");
    title.textContent = label;
    for (const value of values) select.add(new Option(labels[value], value));
    select.value = selected;
    select.addEventListener("change", () => change(select.value as T));
    row.append(title, select);
    group.append(row);
  }
  group.append(viewChoice(session.pendingDisplay ?? session.display, (v) => { session.pendingDisplay = v; }, (v) => {
    session.pendingDisplay = null;
    session.setDisplay(v);
  }));
  add("Controls", INPUT_CHOICES, INPUT_LABEL, session.input, (v) => { session.input = v; });
  if (session.displayError) {
    const error = document.createElement("div");
    error.setAttribute("role", "status");
    error.textContent = session.displayError;
    group.append(error);
  }
  return group;
}
