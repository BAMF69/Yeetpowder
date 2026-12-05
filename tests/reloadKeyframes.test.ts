import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { isReloadEditTrack, RELOAD_TRACKS, sampleReloadFrames, validReloadFrames } from "../src/game/yeet/reloadKeyframes";
import { defaultReloadFrames, reloadPose, reloadTracks, reloadWrist, sampleReloadWrist } from "../src/game/yeet/reloadPose";

describe("reload keyframes", () => {
  it("turns the launcher left and keeps the Kaboomerax canister's rightward turn", () => {
    for (const id of RELOAD_TRACKS) {
      const frames = defaultReloadFrames(id);
      expect(validReloadFrames(frames)).toBe(true);
      const pose = sampleReloadFrames(frames, 0.5);
      expect(pose.action).toBe(0.5);
      if (id === "axe-grenade") {
        expect(pose.yaw).toBeLessThan(0);
        expect(pose.roll).toBeGreaterThan(0);
      }
      else {
        expect(pose.yaw).toBeGreaterThan(0);
        if (id === "shotgun") expect(pose.roll).toBeGreaterThan(0);
        else expect(pose.roll).toBeLessThan(0);
      }
    }
  });

  it("eases the pose while advancing the rig action linearly", () => {
    const frames = defaultReloadFrames("rocket");
    const pose = sampleReloadFrames(frames, 0.055);
    expect(pose.yaw).toBeCloseTo(48 * 0.15625);
    expect(pose.action).toBeCloseTo(0.055);
    frames[1].action = 1;
    expect(validReloadFrames(frames)).toBe(false);
  });

  it("uses the Kaboomerax canister timeline when a canister reload is active", () => {
    expect(reloadPose("axe", 0.8, 0.3)?.action).toBeCloseTo(0.3);
    expect(reloadPose("axe", 0.8)?.action).toBeCloseTo(0.8);
    expect(reloadPose("axe", 0)).toBeUndefined();
  });

  it("uses the saved Pea Pistol wrist track and returns to the starting pose", () => {
    expect(reloadTracks.get("pistol-left")).toHaveLength(5);
    const start = new Quaternion(), middle = new Quaternion(), end = new Quaternion();
    const startPose = reloadWrist("pistol", 0, start)!;
    const middlePose = reloadWrist("pistol", 0.082, middle)!;
    const endPose = reloadWrist("pistol", 1, end)!;
    expect(middlePose.x).not.toBeCloseTo(startPose.x);
    expect(endPose.x).toBeCloseTo(startPose.x);
    expect(endPose.y).toBeCloseTo(startPose.y);
    expect(endPose.z).toBeCloseTo(startPose.z);
    expect(Math.abs(end.dot(start))).toBeCloseTo(1);
  });

  it("accepts partial wrist tracks and takes the short turn across the angle wrap", () => {
    const rest = defaultReloadFrames("pistol")[0];
    const keys = [{ ...rest, at: 0.1, action: 0.1, roll: 170 }, { ...rest, at: 0.9, action: 0.9, roll: -170 }];
    expect(isReloadEditTrack("pistol-left")).toBe(true);
    expect(isReloadEditTrack("shield-left")).toBe(false);
    expect(validReloadFrames(keys, true)).toBe(true);
    expect(validReloadFrames(keys)).toBe(false);
    expect(sampleReloadWrist(keys, 0)).toBeUndefined();
    expect(Math.abs(sampleReloadWrist(keys, 0.5)!.roll)).toBeCloseTo(180);
  });
});
