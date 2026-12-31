/** Crop shapes offered when a photo is added to a Vibe Feed post. `ratio` is width / height; null keeps the photo's own shape. */
export const CROP_ASPECTS = [
  { key: "original", label: "Original", ratio: null },
  { key: "1:1", label: "1:1", ratio: 1 },
  { key: "4:5", label: "4:5", ratio: 4 / 5 },
  { key: "16:9", label: "16:9", ratio: 16 / 9 },
] as const;
export type CropAspectKey = typeof CROP_ASPECTS[number]["key"];
export type Size = { w: number; h: number };
export const CROP_MIN_ZOOM = 1;
export const CROP_MAX_ZOOM = 4;

export function aspectRatio(key: CropAspectKey, natural: Size) {
  const found = CROP_ASPECTS.find(a => a.key === key);
  return found?.ratio ?? (natural.h > 0 ? natural.w / natural.h : 1);
}

/** The largest frame of the given shape that fits inside the available box. */
export function frameSize(ratio: number, maxW: number, maxH: number): Size {
  const w = Math.min(maxW, maxH * ratio);
  return { w: Math.round(w), h: Math.round(w / ratio) };
}

/** On-screen scale at zoom 1: the photo just covers the frame. */
export function coverScale(natural: Size, frame: Size) {
  return Math.max(frame.w / natural.w, frame.h / natural.h);
}

export function clampZoom(zoom: number) {
  return Math.min(CROP_MAX_ZOOM, Math.max(CROP_MIN_ZOOM, zoom));
}

/** Keeps the photo covering the whole frame so no empty edge can be exported. */
export function clampPan(x: number, y: number, zoom: number, natural: Size, frame: Size) {
  const scale = coverScale(natural, frame) * zoom;
  const maxX = Math.max(0, (natural.w * scale - frame.w) / 2);
  const maxY = Math.max(0, (natural.h * scale - frame.h) / 2);
  return { x: Math.min(maxX, Math.max(-maxX, x)) || 0, y: Math.min(maxY, Math.max(-maxY, y)) || 0 };
}

/** The part of the original photo, in its own pixels, that the frame currently shows. */
export function cropRect(natural: Size, frame: Size, zoom: number, pan: { x: number; y: number }) {
  const scale = coverScale(natural, frame) * zoom;
  const sw = Math.min(natural.w, frame.w / scale);
  const sh = Math.min(natural.h, frame.h / scale);
  const sx = Math.min(natural.w - sw, Math.max(0, (natural.w - sw) / 2 - pan.x / scale));
  const sy = Math.min(natural.h - sh, Math.max(0, (natural.h - sh) / 2 - pan.y / scale));
  return { sx, sy, sw, sh };
}

/** A post appears on its author's profile only when it is public and the switch is on. */
export function showsOnProfile(anonymous: boolean, wanted: boolean) {
  return !anonymous && wanted;
}
