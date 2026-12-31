import { describeUploadError } from "@/lib/upload-error";

/** Where a Vibe Feed publish attempt stopped; decides the message and what the logs say. */
export type PublishStage = "moderation" | "upload" | "save";

/** A post is ready to send when it has text or an attached photo or video; either one is enough. */
export function canSubmitPost(text: string, hasMedia: boolean) {
  return text.trim().length > 0 || hasMedia;
}

/**
 * What the media columns hold for uploaded files: a durable bucket/path marker, never an expiring link.
 * Readers sign a fresh link from media_bucket + media_path every time.
 */
export function mediaMarker(bucket: string, path: string) {
  return `storage:${bucket}/${path}`;
}

/** Vibe Feed videos: short clips only. */
export const FEED_VIDEO_MAX_SECONDS = 60;
export const FEED_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const FEED_VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime"] as const;

/** Why a video can't go in a Vibe Feed post, or null when it can. Pass the length once it is known. */
export function feedVideoProblem(file: { type: string; size: number }, seconds?: number): string | null {
  const mime = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(FEED_VIDEO_MIMES as readonly string[]).includes(mime)) return "Only MP4, WebM or MOV videos can be posted.";
  if (file.size <= 0) return "That video file is empty.";
  if (file.size > FEED_VIDEO_MAX_BYTES) return `That video is ${(file.size / 1024 / 1024).toFixed(0)} MB. Vibe Feed videos must be 50 MB or smaller.`;
  if (seconds !== undefined && seconds > FEED_VIDEO_MAX_SECONDS + 0.5) return `That video is ${Math.round(seconds)} seconds long. Vibe Feed videos can be up to 60 seconds.`;
  return null;
}

/** A plain-language reason for a failed publish; the post stays in the composer so it can be retried. */
export function publishErrorMessage(stage: PublishStage, error?: unknown) {
  if (stage === "moderation") return "The safety check didn't respond, so nothing was posted. Your post is still here — tap Retry.";
  if (stage === "upload") return describeUploadError(error);
  const detail = error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string" ? (error as { message: string }).message : "";
  return detail ? `Your post couldn't be saved (${detail.slice(0, 140)}). It is still here — tap Retry.` : "Your post couldn't be saved. It is still here — tap Retry.";
}
