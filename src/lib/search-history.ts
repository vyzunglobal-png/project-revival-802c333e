/** "Recent Searches" kept on this device, one list per signed-in account; newest first, no duplicates. */
export const SEARCH_HISTORY_PREFIX = "vyzun_recent_searches:";
/** The old list shared by every account on the device; it is deleted, never read. */
export const LEGACY_SEARCH_HISTORY_KEY = "vyzun-recent-searches";
/** Each account has its own list. Signed-out visitors get no saved list at all. */
export const searchHistoryKey = (userId: string | null | undefined) => (userId ? `${SEARCH_HISTORY_PREFIX}${userId}` : null);
export const SEARCH_HISTORY_MAX = 20;

/** A finished search (Enter) or a tapped person, saved with their photo. */
export type RecentSearch = { label: string; username?: string; avatar?: string | null };

/** Only whole searches count: single keystrokes like "U" are never saved. */
export function isSavableTerm(term: string) {
  return term.trim().replace(/^[@#]/, "").length >= 2;
}

const keyOf = (e: RecentSearch) => (e.username ? `@${e.username}` : e.label).toLowerCase();

export function addSearch(list: RecentSearch[], entry: RecentSearch): RecentSearch[] {
  const label = entry.label.trim().slice(0, 40);
  if (!entry.username && !isSavableTerm(label)) return list;
  const next = { ...entry, label };
  return [next, ...list.filter(x => keyOf(x) !== keyOf(next))].slice(0, SEARCH_HISTORY_MAX);
}

export function readSearches(storage: Pick<Storage, "getItem"> | undefined, userId: string | null | undefined): RecentSearch[] {
  const key = searchHistoryKey(userId);
  if (!key) return [];
  try {
    const raw = storage?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((x): RecentSearch[] => {
      if (typeof x === "string") return isSavableTerm(x) ? [{ label: x }] : [];
      if (x && typeof x === "object" && typeof (x as RecentSearch).label === "string") {
        const e = x as RecentSearch;
        if (!e.username && !isSavableTerm(e.label)) return [];
        return [{ label: e.label, ...(typeof e.username === "string" ? { username: e.username } : {}), ...(typeof e.avatar === "string" ? { avatar: e.avatar } : {}) }];
      }
      return [];
    }).slice(0, SEARCH_HISTORY_MAX);
  } catch { return []; }
}

export function writeSearches(storage: Pick<Storage, "setItem" | "removeItem"> | undefined, userId: string | null | undefined, list: RecentSearch[]) {
  const key = searchHistoryKey(userId);
  if (!key) return;
  try { if (list.length) storage?.setItem(key, JSON.stringify(list)); else storage?.removeItem(key); } catch { /* storage full or blocked */ }
}

/** Removes the old device-wide list so one account never sees another's searches. */
export function dropSharedSearches(storage: Pick<Storage, "removeItem"> | undefined) {
  try { storage?.removeItem(LEGACY_SEARCH_HISTORY_KEY); } catch { /* storage blocked */ }
}
