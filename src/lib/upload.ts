import { supabase } from "@/integrations/supabase/client";
import { accessToken as readAccessToken } from "@/lib/auth";
import { validateImageFile, validateVideoFile } from "@/lib/sanitize";
import { isRetryableUpload, UploadError, uploadDetail } from "@/lib/upload-error";

export const UPLOAD_CHUNK_BYTES = 6 * 1024 * 1024;

/**
 * Direct-to-cloud streaming upload with real-time progress events.
 * Streams the raw File/Blob binary straight to Cloud Storage CDN via signed upload URL
 * without loading video bytes into JS memory (no FileReader/arrayBuffer/canvas re-encoding).
 */
export async function uploadWithProgress(bucket: string, path: string, blob: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  // A dropped connection, a timeout or a busy service gets two more tries, each with a fresh upload link.
  const waits = [1500, 4000];
  for (let attempt = 0; ; attempt++) {
    try { await uploadOnce(bucket, path, blob, onProgress, signal); return; }
    catch (error) {
      // The file arrived but the reply was lost: the retry finds it already stored.
      if (attempt > 0 && error instanceof UploadError && (error.status === 409 || /already exists|duplicate/i.test(error.message))) { onProgress(1); return; }
      const wait = waits[attempt];
      if (wait === undefined || signal?.aborted || !isRetryableUpload(error)) throw error;
      console.warn(`[upload] attempt ${attempt + 1} failed, retrying`, error);
      onProgress(0);
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
}

async function uploadOnce(bucket: string, path: string, blob: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const problem = blob.type.startsWith("video/") ? validateVideoFile(blob) : blob.type.startsWith("image/") ? validateImageFile(blob) : null;
  if (problem) throw new Error(problem);
  if (signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
  if (!path || path.includes("..") || path.includes("\\") || path.startsWith("/")) {
    throw new Error("invalid_upload_path");
  }
  const signed = await supabase.storage.from(bucket).createSignedUploadUrl(path);
  if (signed.error || !signed.data?.signedUrl) {
    const status = Number((signed.error as { statusCode?: string | number; status?: number } | null)?.statusCode ?? (signed.error as { status?: number } | null)?.status);
    const message = signed.error?.message ?? "";
    throw new UploadError(/fetch|network/i.test(message) ? "network" : "refused", message || "The upload couldn't be started.", Number.isFinite(status) && status > 0 ? status : undefined);
  }
  const url = signed.data.signedUrl;
  if (blob.size > UPLOAD_CHUNK_BYTES) {
    const { Upload } = await import("tus-js-client");
    const token = signed.data.token;
    if (!token) throw new Error("upload_link_failed");
    const base = import.meta.env['VITE_SUPABASE_URL'];
    if (!base) throw new Error("upload_endpoint_unavailable");
    const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];
    const accessToken = await readAccessToken();
    if (!accessToken) throw new Error("Sign in to upload media.");
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => signal?.removeEventListener("abort", abort);
      const upload = new Upload(blob, {
        endpoint: `${base.replace(/\/$/, "")}/storage/v1/upload/resumable`,
        headers: { Authorization: `Bearer ${accessToken}`, "x-signature": token, "x-upsert": "false", ...(key ? { apikey: key } : {}) },
        chunkSize: UPLOAD_CHUNK_BYTES,
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
        uploadDataDuringCreation: true,
        storeFingerprintForResuming: false,
        metadata: { bucketName: bucket, objectName: path, contentType: blob.type, cacheControl: "3600" },
        onProgress: (sent, total) => onProgress(total ? sent / total : 0),
        onError: (failure) => {
          cleanup();
          const response = (failure as { originalResponse?: { getStatus(): number; getBody(): string } | null }).originalResponse;
          const status = response?.getStatus();
          reject(status ? new UploadError(status >= 500 ? "server" : "refused", uploadDetail(response?.getBody()) || `Upload refused (${status}).`, status) : new UploadError("network", "network"));
        },
        onSuccess: () => { cleanup(); resolve(); },
      });
      const abort = () => { void upload.abort(true).catch(() => undefined); cleanup(); reject(new DOMException("Upload cancelled", "AbortError")); };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      upload.start();
    });
    onProgress(1);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", blob.type || "application/octet-stream");
    xhr.setRequestHeader("cache-control", "public, max-age=31536000, immutable");
    xhr.setRequestHeader("x-upsert", "false");
    const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
    if (key) xhr.setRequestHeader("apikey", key);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    const abort = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    xhr.timeout = 15 * 60 * 1000;
    xhr.onload = () => { cleanup(); xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError(xhr.status >= 500 ? "server" : "refused", uploadDetail(xhr.responseText) || `Upload refused (${xhr.status}).`, xhr.status)); };
    xhr.onerror = () => { cleanup(); reject(new UploadError("network", "network")); };
    xhr.ontimeout = () => { cleanup(); reject(new UploadError("timeout", "timeout")); };
    xhr.onabort = () => { cleanup(); reject(new DOMException("Upload cancelled", "AbortError")); };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { cleanup(); reject(new DOMException("Upload cancelled", "AbortError")); return; }
    xhr.send(blob);
  });
  onProgress(1);
}
