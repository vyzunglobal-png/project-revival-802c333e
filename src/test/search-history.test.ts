import { describe, expect, it } from "vitest";
import { addSearch, dropSharedSearches, LEGACY_SEARCH_HISTORY_KEY, readSearches, searchHistoryKey, SEARCH_HISTORY_MAX, writeSearches, type RecentSearch } from "@/lib/search-history";

describe("recent searches", () => {
  it("keeps earlier searches when a new one is added", () => {
    expect(addSearch([{ label: "alice" }], { label: "bob" }).map(e => e.label)).toEqual(["bob", "alice"]);
  });
  it("moves a repeated search to the top without duplicating it", () => {
    expect(addSearch([{ label: "bob" }, { label: "Alice" }], { label: "alice" }).map(e => e.label)).toEqual(["alice", "bob"]);
  });
  it("never saves a single keystroke", () => {
    expect(addSearch([], { label: "U" })).toEqual([]);
    expect(readSearches({ getItem: () => JSON.stringify(["U", "uma"]) }, "user-a")).toEqual([{ label: "uma" }]);
  });
  it("saves a tapped person with their username and photo", () => {
    const list = addSearch([], { label: "Uma", username: "uma", avatar: "https://x/a.png" });
    expect(list[0]).toEqual({ label: "Uma", username: "uma", avatar: "https://x/a.png" });
  });
  it("caps the list", () => {
    let list: RecentSearch[] = [];
    for (let i = 0; i < 30; i++) list = addSearch(list, { label: `q${i}` });
    expect(list).toHaveLength(SEARCH_HISTORY_MAX);
  });
  it("survives corrupt storage", () => {
    expect(readSearches({ getItem: () => "{bad" }, "user-a")).toEqual([]);
  });
});

describe("recent searches belong to one account", () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  }
  it("stores each account under its own key", () => {
    expect(searchHistoryKey("abc")).toBe("vyzun_recent_searches:abc");
    expect(searchHistoryKey(null)).toBeNull();
  });
  it("never shows one account's searches to another", () => {
    const storage = fakeStorage();
    writeSearches(storage, "user-a", [{ label: "campus party" }]);
    expect(readSearches(storage, "user-a")).toEqual([{ label: "campus party" }]);
    expect(readSearches(storage, "user-b")).toEqual([]);
  });
  it("starts a new account, and a signed-out visitor, with an empty list", () => {
    const storage = fakeStorage();
    storage.setItem(LEGACY_SEARCH_HISTORY_KEY, JSON.stringify([{ label: "Lovable's Test Account", username: "lovable" }]));
    expect(readSearches(storage, "brand-new")).toEqual([]);
    expect(readSearches(storage, null)).toEqual([]);
    writeSearches(storage, null, [{ label: "ignored" }]);
    expect([...storage.data.keys()]).toEqual([LEGACY_SEARCH_HISTORY_KEY]);
    dropSharedSearches(storage);
    expect(storage.data.size).toBe(0);
  });
  it("clearing one account's list leaves the other account's list alone", () => {
    const storage = fakeStorage();
    writeSearches(storage, "user-a", [{ label: "alpha" }]);
    writeSearches(storage, "user-b", [{ label: "beta" }]);
    writeSearches(storage, "user-a", []);
    expect(readSearches(storage, "user-a")).toEqual([]);
    expect(readSearches(storage, "user-b")).toEqual([{ label: "beta" }]);
  });
});
