import { describe, expect, it } from "vitest";
import { buildThreads, commentActions, threadRootId, type CommentRow } from "@/lib/comments";

const row = (id: string, created_at: string, parent_id: string | null = null): CommentRow => ({ id, body: id, user_id: "u", created_at, parent_id, likes: 0, liked: false });

describe("comment threads", () => {
  it("shows newest comments first with replies under their comment, oldest first", () => {
    const threads = buildThreads([
      row("a", "2026-12-01T10:00:00Z"), row("b", "2026-12-01T11:00:00Z"),
      row("a2", "2026-12-01T10:30:00Z", "a"), row("a1", "2026-12-01T10:10:00Z", "a"),
    ]);
    expect(threads.map(t => t.id)).toEqual(["b", "a"]);
    expect(threads[1]?.replies.map(r => r.id)).toEqual(["a1", "a2"]);
  });
  it("keeps a reply whose comment is gone as its own thread", () => {
    expect(buildThreads([row("orphan", "2026-12-01T10:00:00Z", "missing")]).map(t => t.id)).toEqual(["orphan"]);
  });
  it("keeps threads one level deep: a reply to a reply joins the same thread", () => {
    expect(threadRootId({ id: "r", parent_id: "root" })).toBe("root");
    expect(threadRootId({ id: "root", parent_id: null })).toBe("root");
  });
  it("lets only the author delete, the creator moderate, and others report", () => {
    expect(commentActions({ user_id: "me" }, "me")).toEqual({ canDelete: true, canReport: false });
    expect(commentActions({ user_id: "them" }, "me")).toEqual({ canDelete: false, canReport: true });
    expect(commentActions({ user_id: "them" }, "me", true)).toEqual({ canDelete: true, canReport: true });
    expect(commentActions({ user_id: "them" }, undefined, true)).toEqual({ canDelete: false, canReport: false });
  });
});
