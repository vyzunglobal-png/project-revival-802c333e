/** A failed upload with what the storage service actually said, so screens can explain it. */
export class UploadError extends Error {
  readonly status: number | undefined;
  readonly kind: "network" | "timeout" | "server" | "refused";
  constructor(kind: UploadError["kind"], detail: string, status?: number) {
    super(detail || kind);
    this.name = "UploadError";
    this.kind = kind;
    this.status = status;
  }
}

/** Worth another try: the connection dropped, it timed out, or the service was briefly busy. */
export function isRetryableUpload(error: unknown) {
  if (!(error instanceof UploadError)) return false;
  return error.kind === "network" || error.kind === "timeout" || error.status === 429 || (error.status !== undefined && error.status >= 500);
}

/** Reads the service's own message out of a JSON or plain-text error body. */
export function uploadDetail(body: string | null | undefined) {
  const text = (body ?? "").trim();
  if (!text) return "";
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object") {
      const o = parsed as Record<string, unknown>;
      const message = o["message"] ?? o["error"];
      if (typeof message === "string") return message.slice(0, 200);
    }
  } catch { /* not JSON */ }
  return text.slice(0, 200);
}

/** The real reason an upload failed, in plain words. */
export function describeUploadError(error: unknown, maxLabel = "50 MB"): string {
  const detail = error instanceof Error ? error.message : "";
  const status = error instanceof UploadError ? error.status : undefined;
  const kind = error instanceof UploadError ? error.kind : undefined;
  if (/^(Only|Images|Videos|That|Sign in) /.test(detail)) return detail;
  if (kind === "timeout" || /timeout/i.test(detail)) return "The upload took too long and stopped. Check your connection, then tap Retry.";
  if (kind === "network" || /network|failed to fetch|load failed/i.test(detail)) return "The connection dropped during the upload, even after several tries. Check your internet, then tap Retry.";
  if (status === 413 || /too large|exceeded|maximum allowed size/i.test(detail)) return `That file is larger than the ${maxLabel} limit. Choose a smaller one.`;
  if (status === 415 || /mime type|not supported/i.test(detail)) return "That file type isn't allowed. Use an MP4, WebM or MOV video, or a JPEG, PNG or WebP photo.";
  if (status === 401 || status === 403 || /row-level security|unauthorized|jwt|permission/i.test(detail)) return "The upload wasn't allowed — your sign-in may have expired. Sign in again, then tap Retry.";
  if (status === 409 || /already exists|duplicate/i.test(detail)) return "A file with the same name is already there. Tap Retry to send it again.";
  if (status === 429) return "Too many uploads at once. Wait a moment, then tap Retry.";
  if (status !== undefined && status >= 500) return `The storage service had a problem (error ${status}). Tap Retry in a moment.`;
  return detail && !/^upload_/.test(detail) ? `The upload failed: ${detail}` : "The upload failed before it finished. Tap Retry.";
}
