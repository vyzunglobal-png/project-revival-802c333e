import { describe, expect, it } from "vitest";
import { parseAttachment } from "@/lib/chat-attachments";

describe("chat attachments", () => {
  it("keeps a shared Reel as a structured card", () => {
    const a = parseAttachment({ type: "reel", reel_id: "11111111-1111-1111-1111-111111111111", video_url: "https://cdn/v.mp4", caption: "hi", creator_username: "rhea", creator_avatar: null });
    expect(a).toMatchObject({ type: "reel", creator_username: "rhea", video_url: "https://cdn/v.mp4" });
  });
  it("rejects unsafe or malformed attachments", () => {
    expect(parseAttachment({ type: "reel", reel_id: "not-a-uuid" })).toBeNull();
    expect(parseAttachment({ type: "reel", reel_id: "11111111-1111-1111-1111-111111111111", video_url: "javascript:alert(1)" })).toMatchObject({ video_url: null });
    expect(parseAttachment({ type: "aura", score: 500, colors: ["url(x)"] })).toMatchObject({ score: 100, colors: ["#8b5cf6", "#8b5cf6"] });
  });
});

describe("chat media attachments", () => {
  const path = "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.jpg";
  it("accepts a photo stored in private chat storage", async () => {
    const { parseAttachment, chatMessageText } = await import("@/lib/chat-attachments");
    const media = parseAttachment({ type: "media", kind: "image", bucket: "chat-media", path, name: "sunset.jpg" });
    expect(media).toEqual({ type: "media", kind: "image", path, name: "sunset.jpg" });
    expect(chatMessageText({ body: null, attachment: { type: "media", kind: "audio", bucket: "chat-media", path } })).toBe("Voice note");
  });
  it("rejects files from another bucket, raw links and unknown kinds", async () => {
    const { parseAttachment } = await import("@/lib/chat-attachments");
    expect(parseAttachment({ type: "media", kind: "image", bucket: "avatars", path })).toBeNull();
    expect(parseAttachment({ type: "media", kind: "image", bucket: "chat-media", path: "https://evil.example/x.jpg" })).toBeNull();
    expect(parseAttachment({ type: "media", kind: "image", bucket: "chat-media", path: "../" + path })).toBeNull();
    expect(parseAttachment({ type: "media", kind: "file", bucket: "chat-media", path })).toBeNull();
  });
});
