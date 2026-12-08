// ---------------------------------------------------------------------------
// barkData.ts
// Purpose : The sound events for the recorded bark voices, and which voice and pitch an operator uses
//           (data/operator_barks.json). Clips come from tools/audio/barks_import.py.
// Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
// ---------------------------------------------------------------------------
import barksJson from "../../../data/operator_barks.json";
import { BARK_KINDS, type BarkKind } from "../../core/barks";
import { baseOf, type OperatorId } from "../../net/profile";
import type { EventsFile } from "../../shell/audioPlayer";

export const BARKS = barksJson;

interface Voice { recorded?: boolean; stand_in?: Partial<Record<BarkKind, BarkKind>>; operators: Partial<Record<string, number>> }
const recorded = Object.entries(barksJson.voices as unknown as Record<string, Voice>).filter(([, v]) => v.recorded);

/** The recorded voice an operator speaks with, if there is one yet. A kit colour does not change the voice. */
export function voiceOf(operator: OperatorId): string | undefined {
  return recorded.find(([, v]) => baseOf(operator) in v.operators)?.[0];
}

export function barkPitch(voice: string, operator: OperatorId): number {
  return recorded.find(([name]) => name === voice)?.[1].operators[baseOf(operator)] ?? 1;
}

export const barkEvent = (voice: string, kind: BarkKind): string => `bark_${voice}_${kind}`;

/** One event per recorded voice and kind, picking between the two takes. Their own "voice" bus follows the voice
 *  slider without ducking the music the way the announcer's "dialogue" bus does. */
/** The clips one recorded voice uses (a match loads a voice only when an operator speaking it is in the room). */
export function barkFiles(voice: string): string[] {
  return [...new Set(Object.entries(barkEvents).filter(([name]) => barkVoiceOf(name) === voice).flatMap(([, ev]) => ev.files))];
}

/** The voice a bark event belongs to. */
export function barkVoiceOf(event: string): string | undefined {
  return recorded.find(([voice]) => BARK_KINDS.some((kind) => barkEvent(voice, kind) === event))?.[0];
}

export const barkEvents: EventsFile["events"] = Object.fromEntries(recorded.flatMap(([voice, v]) => BARK_KINDS.map((kind) => [
  barkEvent(voice, kind),
  { bus: "voice", files: ["a", "b"].map((take) => `vo/barks/${voice}/${v.stand_in?.[kind] ?? kind}_${take}.mp3`), max_voices: 2 },
])));
