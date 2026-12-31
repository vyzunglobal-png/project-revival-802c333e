export type AuraMatchContext = {
  /** VYZUN AI and other official or system accounts. */
  official: boolean;
  /** True only for a still-anonymous (masked) thread; ordinary chats already show who the person is. */
  anonymous: boolean;
  /** The identity was already revealed in this thread. */
  unmasked: boolean;
  /** A verified mutual-match score from the server, when one exists. */
  score: number | null | undefined;
};

/**
 * The "Aura Match · $4.99 Unmask" banner appears only in a masked anonymous thread that has a real match score.
 * Everywhere else it returns null, so nothing (and no blank gap or "Aura Match · —") is rendered.
 */
export function auraMatchBanner(ctx: AuraMatchContext): { score: number } | null {
  if (ctx.official || !ctx.anonymous || ctx.unmasked) return null;
  if (typeof ctx.score !== "number" || !Number.isFinite(ctx.score)) return null;
  return { score: Math.max(0, Math.min(100, Math.round(ctx.score))) };
}
