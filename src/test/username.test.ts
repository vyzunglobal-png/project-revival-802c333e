import { describe, expect, it } from "vitest";
import { normalizeUsername, suggestUsernames, usernameProblem } from "@/lib/username";

describe("usernames", () => {
  it("allows only lowercase letters, numbers, dots and underscores", () => {
    expect(normalizeUsername("@Maya_01.Vibes!")).toBe("maya_01.vibes");
    expect(normalizeUsername("  Ravi Kumar ")).toBe("ravikumar");
    expect(usernameProblem("maya_01.vibes")).toBeNull();
    expect(usernameProblem("Maya")).not.toBeNull();
    expect(usernameProblem("ma ya")).not.toBeNull();
  });
  it("needs 3 to 24 characters", () => {
    expect(usernameProblem("ab")).toContain("at least 3");
    expect(usernameProblem("abc")).toBeNull();
    expect(usernameProblem("a".repeat(24))).toBeNull();
    expect(usernameProblem("a".repeat(25))).toContain("24");
  });
  it("suggests free, valid handles when one is taken, never the taken ones", () => {
    const taken = new Set(["maya", "maya_", "maya1"]);
    const out = suggestUsernames("maya", taken);
    expect(out).toHaveLength(3);
    for (const name of out) { expect(taken.has(name)).toBe(false); expect(usernameProblem(name)).toBeNull(); expect(name.startsWith("maya")).toBe(true); }
    expect(new Set(out).size).toBe(3);
  });
  it("keeps suggestions within the length limit", () => {
    for (const name of suggestUsernames("a".repeat(24), new Set())) expect(name.length).toBeLessThanOrEqual(24);
  });
});
