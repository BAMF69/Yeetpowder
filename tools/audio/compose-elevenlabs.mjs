import { createWriteStream } from "node:fs";
import { access, mkdir, readFile, rename, rm } from "node:fs/promises";
import { loadEnvFile } from "node:process";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const tracks = [
  { id: "theme", heading: "MAIN THEME", durationMs: 34286 },
  { id: "shark-island", heading: "SHARK ISLAND", durationMs: 38400 },
  { id: "coliseum", heading: "COLISEUM", durationMs: 45000 },
  { id: "industrial-yard", heading: "INDUSTRIAL YARD", durationMs: 40000 },
  { id: "scrapyard", heading: "SCRAPYARD (JUNKYARD PARTY)", durationMs: 48000 },
];

const selected = process.argv.slice(2);
if (selected.some((id) => !tracks.some((track) => track.id === id))) {
  console.error(`Track IDs: ${tracks.map(({ id }) => id).join(", ")}`);
  process.exit(1);
}

loadEnvFile(fileURLToPath(new URL("../../.env", import.meta.url)));
const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");
const client = new ElevenLabsClient();
const musicFolder = new URL("../../assets_src/audio/music/", import.meta.url);
const outputFolder = new URL("elevenlabs/", musicFolder);
const briefs = await readFile(new URL("elevenlabs-prompts.txt", musicFolder), "utf8");
const sections = briefs.split(/\r?\n\r?\n(?=[A-Z ()]+ — )/).slice(1);
await mkdir(outputFolder, { recursive: true });

for (const { id, heading, durationMs } of tracks) {
  if (selected.length && !selected.includes(id)) continue;
  const section = sections.find((entry) => entry.startsWith(`${heading} — `));
  if (!section) throw new Error(`Missing music brief for ${heading}`);
  const prompt = section.split(/\r?\n/).slice(1).join("\n").trim();
  const output = new URL(`${id}.mp3`, outputFolder);
  if (await access(output).then(() => true, () => false)) {
    console.log(`Found ${id}.mp3, skipping generation.`);
    continue;
  }
  const partial = new URL(`${id}.mp3.part`, outputFolder);
  try {
    const audio = await client.music.compose({
      prompt,
      modelId: "music_v2_5",
      musicLengthMs: durationMs,
      forceInstrumental: true,
    });
    await pipeline(audio, createWriteStream(partial));
    await rename(partial, output);
    console.log(`Saved ${fileURLToPath(output)}`);
  } catch (error) {
    await rm(partial, { force: true });
    console.error(`ElevenLabs generation failed for ${id}.`, error.statusCode ?? "", JSON.stringify(error.body ?? error.message));
    process.exitCode = 1;
    break;
  }
}
