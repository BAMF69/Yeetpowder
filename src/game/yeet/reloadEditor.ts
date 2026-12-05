import { TUNING, type WeaponId } from "../../core/yeet/tuning";
import { RELOAD_CHANNELS, RELOAD_TRACKS, isReloadTrack, sampleReloadFrames, validReloadFrames,
  type ReloadChannel, type ReloadEditTrack, type ReloadFrame, type ReloadTrack } from "./reloadKeyframes";
import { defaultReloadFrames, reloadTracks, sampleReloadWrist } from "./reloadPose";

const LABELS: Record<ReloadChannel, string> = {
  x: "Hand X", y: "Hand Y", z: "Hand Z", pitch: "Pitch°", yaw: "Yaw°", roll: "Roll°", action: "Action %",
};
const weaponFor = (id: ReloadTrack): WeaponId => id === "axe-grenade" ? "axe" : id;

export function addReloadEditor(parent: HTMLElement, controls: {
  selectWeapon: (weapon: WeaponId) => void;
  showThirdPerson: () => void;
  captureWrist: (weapon: WeaponId) => Omit<ReloadFrame, "at" | "action"> | null;
}) {
  const panel = document.createElement("section");
  panel.setAttribute("aria-label", "Reload keyframes");
  Object.assign(panel.style, { flexBasis: "100%", width: "min(560px, 100%)", maxHeight: "45vh", overflow: "auto",
    color: "#fff", background: "#171526ee", padding: "10px", borderRadius: "6px", font: "13px system-ui" });
  panel.addEventListener("keydown", (e) => e.stopPropagation());
  panel.addEventListener("keyup", (e) => e.stopPropagation());
  const row = () => {
    const div = document.createElement("div");
    Object.assign(div.style, { display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center", marginBottom: "6px" });
    panel.append(div);
    return div;
  };
  const button = (host: HTMLElement, label: string, click: () => void) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.type = "button";
    b.onclick = click;
    host.append(b);
    return b;
  };
  const header = row();
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Reload track");
  for (const id of RELOAD_TRACKS) {
    const name = TUNING.weapons[weaponFor(id)].name;
    select.add(new Option(id === "axe-grenade" ? name + " · grenade canister" : id === "axe" ? name + " · rocket" : name, id));
  }
  header.append(select);
  const mode = document.createElement("select");
  mode.setAttribute("aria-label", "Edit track");
  mode.add(new Option("Gun and parts", "gun"));
  mode.add(new Option("Third-person left wrist", "wrist"));
  header.append(mode);
  const source = document.createElement("input");
  source.type = "checkbox";
  const sourceLabel = document.createElement("label");
  sourceLabel.append(source, " Preview original motion");
  sourceLabel.hidden = true;
  header.append(sourceLabel);
  const play = button(header, "Play", () => {
    if (playing) { playing = false; play.textContent = "Play"; }
    else {
      if (at >= 1) setTime(0);
      playing = true;
      play.textContent = "Pause";
    }
  });
  const timelineRow = row();
  const timeline = document.createElement("input");
  timeline.type = "range";
  timeline.min = "0";
  timeline.max = "1";
  timeline.step = "0.001";
  timeline.style.flex = "1 1 160px";
  timeline.setAttribute("aria-label", "Reload timeline");
  const timeLabel = document.createElement("output");
  const seconds = document.createElement("input");
  seconds.type = "number";
  seconds.min = "0";
  seconds.step = "0.01";
  seconds.style.width = "5em";
  seconds.setAttribute("aria-label", "Time in seconds");
  const seek = document.createElement("label");
  seek.append("Time (s) ", seconds);
  timelineRow.append(timeline, seek, timeLabel);
  const keyRow = row(), fields = row(), actions = row();
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  panel.append(status);
  parent.append(panel);
  const drafts = new Map<ReloadEditTrack, ReloadFrame[]>();
  const initial = new URLSearchParams(location.search).get("track");
  let id: ReloadTrack = isReloadTrack(initial) ? initial : "pistol";
  mode.value = new URLSearchParams(location.search).get("edit") === "wrist" ? "wrist" : "gun";
  let at = 0, playing = false, saving = false;
  const isWrist = () => mode.value === "wrist";
  const trackId = (): ReloadEditTrack => isWrist() ? `${id}-left` : id;
  const duration = () => id === "axe-grenade" ? TUNING.axe.grenadeReload : TUNING.weapons[weaponFor(id)].reload;
  let frames = readTrack();
  let clipboard: { wrist: boolean; frame: ReloadFrame } | undefined;
  const inputs = new Map<ReloadChannel, HTMLInputElement>();

  function readTrack() {
    const track = trackId();
    return drafts.get(track) ?? structuredClone([...(reloadTracks.get(track) ?? (isWrist() ? [] : defaultReloadFrames(id)))]);
  }
  function publish() {
    drafts.set(trackId(), frames);
    reloadTracks.set(trackId(), frames);
    status.textContent = isWrist() && source.checked ? "Unsaved changes · turn off Preview original motion to see the edits" : "Unsaved changes";
    renderKeys();
  }
  for (const key of RELOAD_CHANNELS) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "number";
    input.step = key.length === 1 ? "0.005" : "1";
    input.min = String(key === "action" ? 0 : key.length === 1 ? -2 : -180);
    input.max = String(key === "action" ? 100 : key.length === 1 ? 2 : 180);
    input.style.width = "5.2em";
    input.oninput = () => {
      if (!Number.isFinite(input.valueAsNumber) || input.validity.rangeOverflow || input.validity.rangeUnderflow) return;
      const frame = frames.find((f) => f.at === at);
      if (!frame) return;
      frame[key] = key === "action" ? input.valueAsNumber / 100 : input.valueAsNumber;
      publish();
    };
    label.append(LABELS[key] + " ", input);
    if (key === "action") label.dataset.partTiming = "";
    fields.append(label);
    inputs.set(key, input);
  }
  const keyTimeLabel = document.createElement("label");
  const keyTime = document.createElement("input");
  keyTime.type = "number";
  keyTime.min = "0.1";
  keyTime.max = "99.9";
  keyTime.step = "0.1";
  keyTime.style.width = "5em";
  keyTimeLabel.append("Keyframe % ", keyTime);
  fields.prepend(keyTimeLabel);
  keyTime.onchange = () => {
    const frame = frames.find((f) => f.at === at);
    const next = Math.round(keyTime.valueAsNumber * 10) / 1000;
    if (!frame || !Number.isFinite(next) || next <= 0 || next >= 1 || frames.some((f) => f !== frame && f.at === next)) {
      setTime(at);
      return;
    }
    frame.at = next;
    if (isWrist()) frame.action = next;
    frames.sort((a, b) => a.at - b.at);
    publish();
    setTime(next);
  };
  function pause() {
    playing = false;
    play.textContent = "Play";
  }

  function currentFrame(): ReloadFrame | null {
    if (!isWrist()) return { ...sampleReloadFrames(frames, at), at };
    const pose = controls.captureWrist(weaponFor(id));
    if (!pose) {
      status.textContent = "Show the selected weapon in third person before capturing.";
      return null;
    }
    return { ...pose, at, action: at };
  }

  function putKey(frame: ReloadFrame, time: number) {
    const exists = frames.find((f) => f.at === time);
    if (frames.length >= 48 && !exists) return;
    const action = isWrist() ? time : time === 0 || time === 1 ? time : frame.action;
    frames = [...frames.filter((f) => f.at !== time), { ...frame, at: time, action }].sort((a, b) => a.at - b.at);
    publish();
    setTime(time);
  }

  function captureAt(time: number) {
    pause();
    const frame = currentFrame();
    if (frame) putKey(frame, time);
  }

  const add = button(actions, "Add keyframe", () => captureAt(at));
  const replace = button(actions, "Capture keyframe", () => captureAt(at));
  const anchors = row();
  button(anchors, "Use as start", () => captureAt(0));
  button(anchors, "Use as middle", () => captureAt(0.5));
  button(anchors, "Use as end", () => captureAt(1));
  const copy = button(actions, "Copy keyframe", () => {
    pause();
    const frame = frames.find((f) => f.at === at) ?? currentFrame();
    if (!frame) return;
    clipboard = { wrist: isWrist(), frame: { ...frame } };
    status.textContent = "Keyframe copied";
    setTime(at);
  });
  const paste = button(actions, "Paste keyframe", () => {
    pause();
    if (clipboard?.wrist === isWrist()) putKey(clipboard.frame, at);
  });
  const remove = button(actions, "Delete keyframe", () => {
    frames = frames.filter((f) => f.at !== at);
    publish();
    setTime(at);
  });
  button(actions, "Restore defaults", () => { frames = isWrist() ? [] : defaultReloadFrames(id); publish(); setTime(at); });
  const save = button(actions, "Save track", () => { void saveTrack(); });

  async function saveTrack() {
    if (saving) return;
    if (!validReloadFrames(frames, isWrist())) { status.textContent = "Check keyframe order and pose values."; return; }
    saving = true;
    save.disabled = true;
    const track = trackId(), snapshot = JSON.stringify(frames);
    try {
      const response = await fetch("/__reload-keyframes", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: track, frames: JSON.parse(snapshot) }) });
      if (!response.ok) throw new Error(await response.text());
      if (track === trackId() && snapshot === JSON.stringify(frames)) status.textContent = "Saved to reload-keyframes.json";
    } catch (err) {
      status.textContent = String(err);
    } finally {
      saving = false;
      save.disabled = false;
    }
  }
  function renderKeys() {
    keyRow.replaceChildren();
    for (const frame of frames) button(keyRow, (frame.at * 100).toFixed(1) + "%", () => {
      playing = false;
      play.textContent = "Play";
      setTime(frame.at);
    }).setAttribute("aria-pressed", String(frame.at === at));
  }
  function setTime(value: number) {
    at = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
    timeline.value = String(at);
    seconds.max = String(duration());
    if (document.activeElement !== seconds) seconds.value = (at * duration()).toFixed(3);
    timeLabel.value = "/ " + duration().toFixed(2) + " s";
    const keyframe = frames.find((f) => f.at === at);
    const sample = keyframe ?? (isWrist() ? sampleReloadWrist(frames, at) : sampleReloadFrames(frames, at));
    for (const [key, input] of inputs) {
      input.value = sample ? Number((sample[key] * (key === "action" ? 100 : 1)).toFixed(3)).toString() : "";
      input.disabled = !keyframe || (!isWrist() && (at === 0 || at === 1));
    }
    const endpoint = at === 0 || at === 1;
    add.disabled = Boolean(keyframe) || frames.length >= 48;
    replace.hidden = !isWrist();
    replace.disabled = !keyframe;
    anchors.style.display = isWrist() ? "flex" : "none";
    copy.disabled = isWrist() && !keyframe && playing;
    paste.disabled = clipboard?.wrist !== isWrist();
    remove.disabled = !keyframe || (!isWrist() && endpoint);
    keyTime.disabled = !keyframe || endpoint;
    keyTime.value = (at * 100).toFixed(1);
    for (const [i, b] of Array.from(keyRow.children).entries()) b.setAttribute("aria-pressed", String(frames[i].at === at));
  }
  timeline.oninput = () => { pause(); setTime(timeline.valueAsNumber); };
  seconds.oninput = () => {
    pause();
    if (Number.isFinite(seconds.valueAsNumber)) setTime(seconds.valueAsNumber / duration());
  };
  seconds.onblur = () => {
    seconds.value = (at * duration()).toFixed(3);
  };
  function syncTrack() {
    frames = readTrack();
    pause();
    sourceLabel.hidden = !isWrist();
    panel.querySelector<HTMLElement>("[data-part-timing]")!.hidden = isWrist();
    source.checked = isWrist() && frames.length === 0;
    status.textContent = drafts.has(trackId()) ? "Edited track" : "";
    if (isWrist()) controls.showThirdPerson();
    renderKeys();
    setTime(0);
  }
  function selectTrack() {
    const url = new URL(location.href);
    url.searchParams.set("track", id);
    if (isWrist()) url.searchParams.set("edit", "wrist");
    else url.searchParams.delete("edit");
    history.replaceState(null, "", url);
    controls.selectWeapon(weaponFor(id));
    syncTrack();
  }
  select.onchange = () => {
    if (!isReloadTrack(select.value)) return;
    id = select.value;
    selectTrack();
  };
  mode.onchange = selectTrack;
  select.value = id;
  controls.selectWeapon(weaponFor(id));
  syncTrack();

  return {
    update(dt: number, weapon: WeaponId) {
      if (playing) {
        setTime(at + dt / duration());
        if (at === 1) { playing = false; play.textContent = "Play"; }
      }
      const progress = weapon === weaponFor(id) ? at : 0;
      return { primary: id === "axe-grenade" ? 0 : progress, alternate: id === "axe-grenade" ? progress : 0,
        wrist: isWrist() ? { track: id, at: progress, source: source.checked } : undefined };
    },
  };
}
