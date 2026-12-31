export function applyReadThrough<T extends { created_at: string; is_read: boolean }>(rows: T[], through?: string, visible = false): T[] {
  return rows.map(row => visible || (through && Date.parse(row.created_at) <= Date.parse(through)) ? { ...row, is_read: true } : row);
}

type Collapsible = { id: string; created_at: string; category?: string | undefined; actor_id?: string | null | undefined; payload?: unknown };
const dayOf = (ts: string) => new Date(ts).toDateString();
const noteKey = (payload: unknown) => (payload && typeof payload === "object" && typeof (payload as Record<string, unknown>)["key"] === "string" ? (payload as Record<string, string>)["key"] : "");

/** Private messages live in the inbox, never in Activity. */
export const isFeedNote = (note: { category?: string | undefined }) => note.category !== "message";

/**
 * Newest first, without private-message alerts, and with the same person's repeated action
 * on the same thing on the same day shown once (the newest one).
 */
export function collapseNotes<T extends Collapsible>(notes: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const note of [...notes].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (!isFeedNote(note)) continue;
    if (note.actor_id) {
      const key = `${note.actor_id}|${note.category ?? ""}|${noteKey(note.payload)}|${dayOf(note.created_at)}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(note);
  }
  return out;
}
