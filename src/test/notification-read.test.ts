import { describe, expect, it } from "vitest";
import { applyReadThrough, collapseNotes } from "@/lib/notification-read";
describe("Activity badge cutoff", () => {
  it("keeps the badge at zero for new notifications while Activity is open", () => {
    const rows = [{ created_at: "2026-12-02T12:30:00Z", is_read: false }];
    expect(applyReadThrough(rows, "2026-12-02T12:20:00Z", true).filter(row => !row.is_read)).toHaveLength(0);
    expect(applyReadThrough(rows, "2026-12-02T12:20:00Z", false).filter(row => !row.is_read)).toHaveLength(1);
  });
  it("clears three old unread notifications to zero", () => {
    const rows = [1, 2, 3].map(n => ({ id: n, created_at: "2026-11-29T14:19:00+00:00", is_read: false }));
    expect(applyReadThrough(rows, "2026-11-29T14:20:00.000Z").filter(n => !n.is_read)).toHaveLength(0);
  });
  it("preserves a genuinely new unread notification and masks stale refetches", () => {
    const rows = [{ created_at: "2026-11-29T14:19:59.999Z", is_read: false }, { created_at: "2026-11-29T14:20:00.001Z", is_read: false }];
    expect(applyReadThrough(rows, "2026-11-29T14:20:00.000Z").map(n => n.is_read)).toEqual([true, false]);
  });
});
describe("Activity anti-spam", () => {
  const note = (id: string, created_at: string, category: string, actor_id: string | null, key = "") => ({ id, created_at, category, actor_id, payload: { key } });
  it("shows a person's repeated Vibe toggles on the same day once, the newest", () => {
    const out = collapseNotes([
      note("1", "2026-12-02T10:00:00Z", "vibe", "a", "vibe:a"),
      note("2", "2026-12-02T10:01:00Z", "vibe", "a", "vibe:a"),
      note("3", "2026-12-02T10:02:00Z", "vibe", "a", "vibe:a"),
    ]);
    expect(out.map(n => n.id)).toEqual(["3"]);
  });
  it("keeps different people, different things and different days apart", () => {
    const out = collapseNotes([
      note("1", "2026-12-02T10:00:00Z", "vibe", "a", "vibe:a"),
      note("2", "2026-12-02T10:01:00Z", "vibe", "b", "vibe:b"),
      note("3", "2026-12-02T10:02:00Z", "mention", "a", "post:1"),
      note("4", "2026-12-04T10:00:00Z", "vibe", "a", "vibe:a"),
    ]);
    expect(out.map(n => n.id)).toEqual(["4", "3", "2", "1"]);
  });
  it("never shows private-message alerts in Activity", () => {
    expect(collapseNotes([note("1", "2026-12-02T10:00:00Z", "message", "a"), note("2", "2026-12-02T10:01:00Z", "map_pin", "a", "pin:1")]).map(n => n.id)).toEqual(["2"]);
  });
});
