import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeft, Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { fitWithin, POST_IMAGE_MAX_SIDE } from "@/lib/image-compress";
import { CROP_ASPECTS, CROP_MAX_ZOOM, CROP_MIN_ZOOM, aspectRatio, clampPan, clampZoom, coverScale, cropRect, frameSize, type CropAspectKey, type Size } from "@/lib/post-crop";
import { cn } from "@/lib/utils";

const QUALITY = 0.84;

async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  const make = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, QUALITY));
  const webp = await make("image/webp");
  if (webp && webp.type === "image/webp" && webp.size) return webp;
  const jpeg = await make("image/jpeg");
  if (!jpeg || !jpeg.size) throw new Error("Your browser couldn't save the photo.");
  return jpeg;
}

/** Dark crop and zoom editor for a feed photo: drag to pan, pinch / wheel / slider to zoom, pick a shape, then Apply. */
export default function PostImageEditor({ file, onCancel, onApply }: { file: File; onCancel: () => void; onApply: (cropped: File) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<Size | null>(null);
  const [aspect, setAspect] = useState<CropAspectKey>("original");
  const [box, setBox] = useState<Size>({ w: 320, h: 360 });
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  // Pan and zoom live in a ref and are written straight to the image's transform, so dragging never re-renders.
  const view = useRef({ zoom: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setBox({ w: Math.max(160, el.clientWidth), h: Math.max(160, el.clientHeight) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const frame = natural ? frameSize(aspectRatio(aspect, natural), box.w, box.h) : { w: box.w, h: box.w };
  const base = natural ? coverScale(natural, frame) : 1;
  const geometry = useRef({ natural, frame });
  geometry.current = { natural, frame };

  const paint = useCallback(() => {
    const img = imgRef.current;
    const { zoom: z, x, y } = view.current;
    if (img) img.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${z})`;
  }, []);

  const moveTo = useCallback((nextZoom: number, x: number, y: number) => {
    const { natural: nat, frame: fr } = geometry.current;
    if (!nat) return;
    const z = clampZoom(nextZoom);
    const pan = clampPan(x, y, z, nat, fr);
    const zoomChanged = z !== view.current.zoom;
    view.current = { zoom: z, x: pan.x, y: pan.y };
    paint();
    if (zoomChanged) setZoom(z);
  }, [paint]);

  // A new shape or a resized screen keeps the photo covering the frame.
  useEffect(() => { moveTo(view.current.zoom, view.current.x, view.current.y); }, [aspect, box.w, box.h, natural, moveTo]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const dy = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
      moveTo(view.current.zoom * Math.exp(-dy * 0.0015), view.current.x, view.current.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [moveTo]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.current.zoom };
    }
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      if (a && b && pinch.current.dist > 0) moveTo(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist), view.current.x, view.current.y);
      return;
    }
    if (pointers.current.size === 1) moveTo(view.current.zoom, view.current.x + event.clientX - previous.x, view.current.y + event.clientY - previous.y);
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  function reset() {
    setAspect("original");
    view.current = { zoom: 1, x: 0, y: 0 };
    setZoom(1);
    paint();
  }

  async function apply() {
    if (!natural || saving) return;
    setSaving(true); setError(null);
    try {
      const rect = cropRect(natural, frame, view.current.zoom, view.current);
      const out = fitWithin(Math.round(rect.sw), Math.round(rect.sh), POST_IMAGE_MAX_SIDE);
      const canvas = document.createElement("canvas");
      canvas.width = out.width; canvas.height = out.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Your browser couldn't save the photo.");
      ctx.imageSmoothingQuality = "high";
      let source: CanvasImageSource | null = imgRef.current;
      let close = () => undefined as void;
      if (typeof createImageBitmap === "function") {
        try { const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); if (bitmap.width === natural.w && bitmap.height === natural.h) { source = bitmap; close = () => bitmap.close(); } else bitmap.close(); }
        catch { /* the on-screen image is used instead */ }
      }
      if (!source) throw new Error("That photo can't be opened.");
      ctx.drawImage(source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, out.width, out.height);
      close();
      const blob = await encode(canvas);
      const ext = blob.type === "image/webp" ? "webp" : "jpg";
      onApply(new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.${ext}`, { type: blob.type, lastModified: Date.now() }));
    } catch (problem) { setError(problem instanceof Error ? problem.message : "That photo couldn't be saved. Try another one."); }
    finally { setSaving(false); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Edit photo" className="vz-dark-scope fixed inset-0 z-[80] flex flex-col bg-black text-white">
      <header className="flex items-center gap-3 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <Button variant="ghost" size="icon" onClick={onCancel} aria-label="Cancel" className="h-10 w-10 rounded-full text-white hover:bg-white/10 hover:text-white"><ArrowLeft className="h-5 w-5" /></Button>
        <h2 className="font-display text-lg font-semibold">Edit photo</h2>
      </header>
      <div ref={areaRef} className="mx-4 flex min-h-0 flex-1 items-center justify-center">
        <div
          ref={stageRef}
          data-testid="crop-stage"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          style={{ width: frame.w, height: frame.h }}
          className="relative flex cursor-grab touch-none select-none items-center justify-center overflow-hidden rounded-xl border border-white/40 bg-neutral-900 active:cursor-grabbing"
        >
          {url && <img
            ref={imgRef} src={url} alt="Photo being cropped" draggable={false}
            onLoad={event => { setNatural({ w: event.currentTarget.naturalWidth || 1, h: event.currentTarget.naturalHeight || 1 }); }}
            onError={() => setError("That photo can't be opened. Try a JPEG, PNG or WebP image.")}
            style={natural ? { width: natural.w * base, height: natural.h * base, maxWidth: "none", willChange: "transform" } : { opacity: 0 }}
            className="pointer-events-none shrink-0 select-none"
          />}
        </div>
      </div>
      <div className="space-y-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p role="alert" className="text-center text-xs text-red-300">{error}</p>}
        <div role="radiogroup" aria-label="Crop shape" className="grid grid-cols-4 gap-2">
          {CROP_ASPECTS.map(option => (
            <button key={option.key} type="button" role="radio" aria-checked={aspect === option.key} onClick={() => setAspect(option.key)}
              className={cn("h-9 rounded-full border text-xs font-semibold active:scale-[0.97]", aspect === option.key ? "border-white bg-white text-black" : "border-white/25 text-white/80")}>
              {option.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => moveTo(view.current.zoom - 0.25, view.current.x, view.current.y)} className="text-white hover:bg-white/10 hover:text-white"><Minus className="h-4 w-4" /></Button>
          <Slider aria-label="Zoom" min={CROP_MIN_ZOOM} max={CROP_MAX_ZOOM} step={0.01} value={[zoom]} onValueChange={value => moveTo(value[0] ?? 1, view.current.x, view.current.y)} />
          <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => moveTo(view.current.zoom + 0.25, view.current.x, view.current.y)} className="text-white hover:bg-white/10 hover:text-white"><Plus className="h-4 w-4" /></Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={reset} className="flex h-12 items-center justify-center gap-2 rounded-full border border-white/25 text-sm font-semibold active:scale-[0.98]"><RotateCcw className="h-4 w-4" />Reset</button>
          <button type="button" disabled={!natural || saving} onClick={() => void apply()} className="h-12 rounded-full bg-gradient-brand text-sm font-semibold text-primary-foreground active:scale-[0.98] disabled:opacity-60">{saving ? "Saving…" : "Apply"}</button>
        </div>
      </div>
    </div>
  );
}
