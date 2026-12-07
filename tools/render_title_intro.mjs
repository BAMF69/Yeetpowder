// ---------------------------------------------------------------------------
// render_title_intro.mjs
// Purpose : Export the animated title card as a video with sound (trailers, posts, review).
// Usage   : node tools/render_title_intro.mjs [--sting | --site] [--tall] [out.mp4]   (needs ffmpeg)
//             --sting is the 1.5 s cut, --site is it with yeetpowder.com shot into the screen.
//             Default captures/progress/title-intro.mp4, title-sting.mp4 or title-site.mp4
//             --tall is the 9:16 version (1080x1920), saved with -vertical added to the name.
// Pseudocode: start Vite; open intro.html headless; draw 60 frames a second with seek(); render the soundtrack
//             offline; ffmpeg joins them.
// ---------------------------------------------------------------------------
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const FPS = 60;
const cut = ["sting", "site"].find((c) => process.argv.includes("--" + c)) ?? "full";
const tall = process.argv.includes("--tall");
const name = (cut === "full" ? "title-intro" : "title-" + cut) + (tall ? "-vertical" : "");
const out = resolve(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? `captures/progress/${name}.mp4`);
const work = mkdtempSync(join(tmpdir(), "title-intro-"));
const server = await createServer({ server: { port: 5190, hmr: false }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: tall ? { width: 1080, height: 1920 } : { width: 1672, height: 941 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0] + "intro.html?cut=" + cut + (tall ? "&tall" : ""));
  await page.waitForFunction(() => window.intro, null, { timeout: 60000 });
  const seconds = await page.evaluate(() => window.intro.end);
  for (let i = 0; i <= seconds * FPS; i++) {
    const url = await page.evaluate((t) => { window.intro.seek(t); return window.intro.canvas.toDataURL("image/jpeg", 0.94); }, i / FPS);
    writeFileSync(join(work, String(i).padStart(4, "0") + ".jpg"), Buffer.from(url.split(",")[1], "base64"));
  }
  const pcm = await page.evaluate(async () => {
    const a = await window.intro.renderAudio();
    const l = a.getChannelData(0), r = a.getChannelData(1);
    const bytes = new Uint8Array(l.length * 4);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < l.length; i++) {
      view.setInt16(i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true);
      view.setInt16(i * 4 + 2, Math.max(-1, Math.min(1, r[i])) * 32767, true);
    }
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  });
  writeFileSync(join(work, "sound.pcm"), Buffer.from(pcm, "base64"));
  if (errors.length) console.error("the page reported:\n" + errors.join("\n"));
  mkdirSync(dirname(out), { recursive: true });
  const ffmpeg = spawnSync("ffmpeg", ["-y", "-v", "error", "-framerate", String(FPS), "-i", join(work, "%04d.jpg"),
    "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", join(work, "sound.pcm"), "-vf", "scale=" + (tall ? "1080:1920" : "1672:940"),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-t", String(seconds), out],
    { stdio: "inherit" });
  if (ffmpeg.status !== 0) throw new Error("ffmpeg failed");
  console.log("wrote " + out);
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}
