import type { RoomOptions } from "../net/roomOptions";
import type { TvSetup } from "./ArenaWorld";
export interface CouchSetup { options: RoomOptions; players: number; keyboard: boolean; mixed?: boolean }
let prepared: CouchSetup | null = null;
export function prepareCouch(setup: CouchSetup): void { prepared = setup; }
export function takeCouch(): CouchSetup | null { const setup = prepared; prepared = null; return setup; }
export function hasCouch(): boolean { return prepared !== null; }
/** TV couch (ADR 0010): this screen hosts the room and phones join it; main.ts builds the ArenaWorld. */
let preparedTv: TvSetup | null = null;
export function prepareTv(setup: TvSetup): void { preparedTv = setup; }
export function takeTv(): TvSetup | null { const setup = preparedTv; preparedTv = null; return setup; }
