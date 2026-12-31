/** Per-person, per-device look of one chat: bubble colour and how long messages stay on my side. */
export const CHAT_TINTS = [
  { key: "default", label: "Classic" },
  { key: "cyan", label: "Cyan" },
  { key: "pink", label: "Pink" },
  { key: "gold", label: "Gold" },
] as const;
export type ChatTint = typeof CHAT_TINTS[number]["key"];
export const VANISH_OPTIONS = [
  { key: "off", label: "Off", ms: 0 },
  { key: "24h", label: "24 hours", ms: 24 * 60 * 60 * 1000 },
  { key: "7d", label: "7 days", ms: 7 * 24 * 60 * 60 * 1000 },
] as const;
export type Vanish = typeof VANISH_OPTIONS[number]["key"];
export type ChatLook = { tint: ChatTint; vanish: Vanish };
export const DEFAULT_LOOK: ChatLook = { tint: "default", vanish: "off" };

const storageKey = (userId: string) => `vyzun.chat-look.${userId}`;

export function readChatLooks(userId: string): Record<string, ChatLook> {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "{}") as Record<string, Partial<ChatLook>>;
    return Object.fromEntries(Object.entries(raw).map(([chat, look]) => [chat, {
      tint: CHAT_TINTS.some(t => t.key === look.tint) ? look.tint as ChatTint : "default",
      vanish: VANISH_OPTIONS.some(v => v.key === look.vanish) ? look.vanish as Vanish : "off",
    }]));
  } catch { return {}; }
}

export function writeChatLooks(userId: string, looks: Record<string, ChatLook>) {
  try { localStorage.setItem(storageKey(userId), JSON.stringify(looks)); } catch { /* device storage is optional */ }
}

/** With disappearing messages on, only messages newer than the chosen window stay visible on my side. */
export function withinVanishWindow<T extends { created_at: string }>(messages: readonly T[], vanish: Vanish, now: number): T[] {
  const ms = VANISH_OPTIONS.find(v => v.key === vanish)?.ms ?? 0;
  if (!ms) return [...messages];
  return messages.filter(m => now - new Date(m.created_at).getTime() < ms);
}
