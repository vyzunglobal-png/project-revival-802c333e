/** VYZUN usernames: lowercase letters, numbers, dots and underscores, 3 to 24 characters. */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const PENDING_USERNAME_KEY = "vyzun.pending-username";

/** What the person typed, as the handle it would become. */
export function normalizeUsername(raw: string) {
  return raw.trim().replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, USERNAME_MAX);
}

/** Why a handle can't be used, or null when its shape is fine. */
export function usernameProblem(handle: string): string | null {
  if (handle.length < USERNAME_MIN) return `Use at least ${USERNAME_MIN} characters.`;
  if (handle.length > USERNAME_MAX) return `Use ${USERNAME_MAX} characters or fewer.`;
  if (!/^[a-z0-9_.]+$/.test(handle)) return "Use lowercase letters, numbers, dots or underscores.";
  return null;
}

/** Handles close to a taken one, in the order they are offered; the caller keeps those that are free. */
export function usernameCandidates(handle: string, salt = 0): string[] {
  const base = normalizeUsername(handle).replace(/[._]+$/, "") || "vyzuner";
  const fit = (suffix: string) => `${base.slice(0, USERNAME_MAX - suffix.length)}${suffix}`;
  const n = 10 + (Math.abs(salt) % 90);
  const out = ["_", "1", ".vz", `${n}`, "_x", `.${n}`, "2", `_${n + 1}`, "7", `${n + 7}`].map(fit);
  return [...new Set(out)].filter(name => name !== handle && usernameProblem(name) === null);
}

/** The first few candidates nobody has. */
export function suggestUsernames(handle: string, taken: ReadonlySet<string>, count = 3, salt = 0): string[] {
  return usernameCandidates(handle, salt).filter(name => !taken.has(name)).slice(0, count);
}
