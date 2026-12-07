import lanHosts from "virtual:lan-hosts";
import { DISPLAY_CHOICES, DISPLAY_LABEL, INPUT_CHOICES, INPUT_LABEL } from "../../net/roomSeats";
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
  add("Show my view on", DISPLAY_CHOICES, DISPLAY_LABEL, session.display, (v) => session.setDisplay(v));
  add("Controls", INPUT_CHOICES, INPUT_LABEL, session.input, (v) => { session.input = v; });
  if (session.displayError) {
    const error = document.createElement("div");
    error.setAttribute("role", "status");
    error.textContent = session.displayError;
    group.append(error);
  }
  return group;
}
