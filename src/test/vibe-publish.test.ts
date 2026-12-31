import { describe, expect, it } from "vitest";
import { FEED_VIDEO_MAX_BYTES, FEED_VIDEO_MAX_SECONDS, feedVideoProblem } from "@/lib/vibe-publish";

describe("Vibe Feed video limits", () => {
  it("allows videos up to 60 seconds and 50 MB", () => {
    expect(FEED_VIDEO_MAX_SECONDS).toBe(60);
    expect(FEED_VIDEO_MAX_BYTES).toBe(50 * 1024 * 1024);
    expect(feedVideoProblem({ type: "video/mp4", size: 50 * 1024 * 1024 }, 60)).toBeNull();
  });
  it("refuses a video over 50 MB", () => {
    expect(feedVideoProblem({ type: "video/mp4", size: 50 * 1024 * 1024 + 1 })).toContain("50 MB or smaller");
  });
  it("refuses a video longer than 60 seconds", () => {
    expect(feedVideoProblem({ type: "video/webm", size: 1024 }, 61)).toContain("up to 60 seconds");
  });
  it("accepts mp4, webm and quicktime only", () => {
    for (const type of ["video/mp4", "video/webm", "video/quicktime"]) expect(feedVideoProblem({ type, size: 1024 }, 10)).toBeNull();
    expect(feedVideoProblem({ type: "video/x-msvideo", size: 1024 }, 10)).toContain("Only MP4, WebM or MOV");
    expect(feedVideoProblem({ type: "video/mp4", size: 0 })).toContain("empty");
  });
});
