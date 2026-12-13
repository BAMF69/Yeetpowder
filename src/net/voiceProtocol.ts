export interface VoiceMember {
  id: string;
  slot: number;
}

export interface VoiceRequest {
  t: "voiceOptIn";
  enabled: boolean;
}

export interface VoiceRoster {
  t: "voiceRoster";
  members: VoiceMember[];
}

/** A transport's authority vouches for opted-in, seated players only. */
export function validVoiceRoster(members: unknown): members is VoiceMember[] {
  return Array.isArray(members) && members.length <= 8 &&
    members.every((member) => member && typeof member.id === "string" && member.id.length > 0 &&
      member.id.length <= 128 && Number.isInteger(member.slot) && member.slot >= 0 && member.slot < 8);
}
