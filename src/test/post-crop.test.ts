import { describe, expect, it } from "vitest";
import { aspectRatio, clampPan, cropRect, frameSize, showsOnProfile } from "@/lib/post-crop";

describe("post photo crop", () => {
  const natural = { w: 4000, h: 3000 };
  it("offers Original, 1:1, 4:5 and 16:9 shapes", () => {
    expect(aspectRatio("original", natural)).toBeCloseTo(4 / 3);
    expect(aspectRatio("1:1", natural)).toBe(1);
    expect(aspectRatio("4:5", natural)).toBeCloseTo(0.8);
    expect(aspectRatio("16:9", natural)).toBeCloseTo(16 / 9);
  });
  it("fits the frame inside the available box", () => {
    expect(frameSize(1, 320, 400)).toEqual({ w: 320, h: 320 });
    expect(frameSize(0.8, 320, 300)).toEqual({ w: 240, h: 300 });
  });
  it("exports the centred square at zoom 1 and a smaller area when zoomed", () => {
    const frame = { w: 300, h: 300 };
    expect(cropRect(natural, frame, 1, { x: 0, y: 0 })).toEqual({ sx: 500, sy: 0, sw: 3000, sh: 3000 });
    const zoomed = cropRect(natural, frame, 2, { x: 0, y: 0 });
    expect(zoomed.sw).toBe(1500);
    expect(zoomed.sx).toBe(1250);
  });
  it("never pans past the photo's edge", () => {
    const frame = { w: 300, h: 300 };
    expect(clampPan(9999, 9999, 1, natural, frame)).toEqual({ x: 50, y: 0 });
    const rect = cropRect(natural, frame, 1, clampPan(9999, 0, 1, natural, frame));
    expect(rect.sx).toBe(0);
  });
});

describe("Show on my profile", () => {
  it("is off for anonymous posts and follows the switch for public ones", () => {
    expect(showsOnProfile(true, true)).toBe(false);
    expect(showsOnProfile(false, true)).toBe(true);
    expect(showsOnProfile(false, false)).toBe(false);
  });
});
