import { describe, expect, it } from "vitest";
import { isOnLocalDay, todaysAuraCard } from "@/lib/aura-daily";
import { auraMatchBanner } from "@/lib/aura-match";
import { canSubmitPost, mediaMarker } from "@/lib/vibe-publish";
import { fitWithin } from "@/lib/image-compress";
import { withinVanishWindow } from "@/lib/chat-look";
import { profileDisplayLink, profileLink, profileSharePayload } from "@/lib/vyzun-links";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

describe("one Aura Scan and one Aura Card per day", () => {
  it("shows no card before today's scan, even with cards from earlier days", () => {
    expect(todaysAuraCard([{ createdAt: at(2026, 12, 25) }, { createdAt: 0 }, null], "2026-12-26")).toBeNull();
    expect(todaysAuraCard([], "2026-12-26")).toBeNull();
  });
  it("uses the card scanned today and locks further scans until the next day", () => {
    const today = { createdAt: at(2026, 12, 26, 9) };
    expect(todaysAuraCard([{ createdAt: at(2026, 12, 25) }, today], "2026-12-26")).toBe(today);
    expect(isOnLocalDay(today.createdAt, "2026-12-27")).toBe(false);
  });
});

describe("Aura Match · $4.99 Unmask banner", () => {
  const masked = { official: false, anonymous: true, unmasked: false };
  it("is hidden on official accounts, normal chats, unmasked threads and without a score", () => {
    expect(auraMatchBanner({ ...masked, official: true, score: 88 })).toBeNull();
    expect(auraMatchBanner({ ...masked, anonymous: false, score: 88 })).toBeNull();
    expect(auraMatchBanner({ ...masked, unmasked: true, score: 88 })).toBeNull();
    expect(auraMatchBanner({ ...masked, score: null })).toBeNull();
    expect(auraMatchBanner({ ...masked, score: undefined })).toBeNull();
    expect(auraMatchBanner({ ...masked, score: Number.NaN })).toBeNull();
  });
  it("shows the real score in a masked thread", () => {
    expect(auraMatchBanner({ ...masked, score: 87.6 })).toEqual({ score: 88 });
  });
});

describe("Vibe Feed publishing", () => {
  it("allows a post with text or a photo, and refuses an empty one", () => {
    expect(canSubmitPost("xyz", false)).toBe(true);
    expect(canSubmitPost("", true)).toBe(true);
    expect(canSubmitPost("hello", true)).toBe(true);
    expect(canSubmitPost("   ", false)).toBe(false);
  });
  it("stores a storage marker, never a web link, for uploaded media", () => {
    expect(mediaMarker("posts", "anon/a.jpg")).toBe("storage:posts/anon/a.jpg");
    expect(/^https?:/.test(mediaMarker("posts", "anon/a.jpg"))).toBe(false);
  });
  it("resizes large photos to 1600px on the longest side and leaves small ones alone", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(1200, 3600)).toEqual({ width: 533, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("chat and profile helpers", () => {
  it("keeps only messages inside the disappearing window", () => {
    const now = at(2026, 12, 26);
    const list = [{ created_at: new Date(now - 2 * 86_400_000).toISOString() }, { created_at: new Date(now - 3_600_000).toISOString() }];
    expect(withinVanishWindow(list, "off", now)).toHaveLength(2);
    expect(withinVanishWindow(list, "24h", now)).toHaveLength(1);
    expect(withinVanishWindow(list, "7d", now)).toHaveLength(2);
  });
  it("shares a profile as https://vyzun.app/<handle> and shows it as vyzun.app/@handle", () => {
    expect(profileLink("https://vyzun.app", "@VyzunGlobal")).toBe("https://vyzun.app/vyzunglobal");
    expect(profileDisplayLink("vyzunglobal")).toBe("vyzun.app/@vyzunglobal");
    expect(profileSharePayload("https://vyzun.app", { username: "vyzunglobal", displayName: "VYZUN Global", vibers: 1 })).toEqual({ title: "VYZUN Global (@vyzunglobal) on VYZUN", text: "Vibe with VYZUN Global (@vyzunglobal) on VYZUN · 1 Viber", url: "https://vyzun.app/vyzunglobal" });
  });
});
