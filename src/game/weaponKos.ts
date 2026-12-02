import type { TextStore } from "../core/textStore";
import type { WeaponId } from "../core/yeet/tuning";
import type { Room } from "../net/room";

const file = "weapon-kos.json";
type Count = { player: number; bot: number };

export function recordLocalWeaponKo(store: TextStore, weapon: WeaponId, human: boolean): void {
  try {
    const totals: Partial<Record<WeaponId, Count>> = JSON.parse(store.read(file) ?? "{}") ?? {};
    const count = totals[weapon] ??= { player: 0, bot: 0 };
    count[human ? "player" : "bot"]++;
    store.write(file, JSON.stringify(totals));
  } catch {
    // A full or blocked storage area should leave the match playable.
  }
}

export function trackLocalWeaponKos(room: Room, store: TextStore): void {
  room.onWeaponKo ??= ({ weapon, by }) => {
    if (weapon) recordLocalWeaponKo(store, weapon, room.present[by]);
  };
}
