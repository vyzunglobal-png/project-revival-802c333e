/** Longest side, in pixels, a feed photo keeps after it is resized on the device. */
export const POST_IMAGE_MAX_SIDE = 1600;
const JPEG_QUALITY = 0.82;

/** Scales `width` × `height` down so the longest side is at most `max`; never scales up. */
export function fitWithin(width: number, height: number, max = POST_IMAGE_MAX_SIDE) {
  const longest = Math.max(width, height);
  if (!longest || longest <= max) return { width, height };
  const scale = max / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* fall back to an <img> decode below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Resizes and re-encodes a photo on the device before upload (JPEG, or WebP when the source has transparency).
 * Returns the original file when it is already small or the browser can't shrink it.
 */
export async function compressImage(file: File, maxSide = POST_IMAGE_MAX_SIDE): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  let decoded: Awaited<ReturnType<typeof decode>>;
  try { decoded = await decode(file); } catch { throw new Error("That photo can't be opened. Try a JPEG, PNG or WebP image."); }
  try {
    const size = fitWithin(decoded.width, decoded.height, maxSide);
    const resized = size.width !== decoded.width || size.height !== decoded.height;
    if (!resized && file.size <= 600 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, JPEG_QUALITY));
    if (!blob || !blob.size || (!resized && blob.size >= file.size)) return file;
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + "." + ext, { type: blob.type || type, lastModified: Date.now() });
  } finally { decoded.close(); }
}
