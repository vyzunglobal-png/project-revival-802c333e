/** Branded domains are never invented; links always work on the current origin. */
export function secretDropPath(username: string) {
  return `/ask/@${encodeURIComponent(username.replace(/^@/, "").toLowerCase())}`;
}

export function secretDropLink(origin: string, username: string) {
  return new URL(secretDropPath(username), origin).href;
}

export const SECRET_LIFETIME_MS = 24 * 60 * 60 * 1000;
export function secretExpiresAt(createdAt: number) {
  return createdAt + SECRET_LIFETIME_MS;
}

/** Primary support inbox; the backup inbox is copied on every message so nothing is missed. */
export const SUPPORT_EMAIL = "support@vyzun.app";
export const SUPPORT_BACKUP_EMAIL = "vyzun.global@gmail.com";
export type SupportContext = { handle?: string | null | undefined; route?: string | null | undefined; message?: string | undefined };
/** Opens the person's mail app with support and the backup inbox, the subject, their handle and the screen they were on. */
export function supportMailto(subject: string, context: SupportContext = {}) {
  const details = [context.handle ? `Handle: @${context.handle.replace(/^@/, "")}` : "", context.route ? `Screen: ${context.route}` : ""].filter(Boolean);
  const body = [context.message?.trim() ?? "", details.join("\n")].filter(Boolean).join("\n\n");
  return `mailto:${SUPPORT_EMAIL}?cc=${SUPPORT_BACKUP_EMAIL}&subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;
}

/** Invite codes are usernames: 1–30 lowercase letters, digits or underscores. */
export function normalizeInviteCode(raw: string): string | null {
  const code = raw.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{1,30}$/.test(code) ? code : null;
}

export function invitePath(username: string) {
  const code = normalizeInviteCode(username);
  return code ? `/invite/${code}` : "/";
}

/** Invite links stay on the running app origin until the vyzun.app domain is connected. */
export function inviteLink(origin: string, username: string) {
  return new URL(invitePath(username), origin).href;
}

export const INVITE_STORAGE_KEY = "vyzun.invite.ref";

/** Profile handles: 2–30 letters, digits, dots or underscores, with or without a leading @. */
export function normalizeHandle(raw: string): string | null {
  const handle = raw.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,30}$/.test(handle) ? handle : null;
}
/** Public profile address: /<handle> on the running origin, which is https://vyzun.app/<handle> on the live domain. */
export function profilePath(username: string) {
  return `/${normalizeHandle(username) ?? ""}`;
}
export function profileLink(origin: string, username: string) {
  return new URL(profilePath(username), origin).href;
}
/** How a profile address is written on cards and previews. */
export function profileDisplayLink(username: string) {
  return `vyzun.app/@${normalizeHandle(username) ?? username.replace(/^@/, "")}`;
}
/** What a shared profile carries into WhatsApp, Instagram, X and Messages. */
export function profileSharePayload(origin: string, profile: { username: string; displayName?: string | null | undefined; vibers?: number | null | undefined }) {
  const name = profile.displayName?.trim() || profile.username;
  const vibers = typeof profile.vibers === "number" ? ` · ${profile.vibers} ${profile.vibers === 1 ? "Viber" : "Vibers"}` : "";
  return { title: `${name} (@${profile.username}) on VYZUN`, text: `Vibe with ${name} (@${profile.username}) on VYZUN${vibers}`, url: profileLink(origin, profile.username) };
}
