import logoAsset from "@/assets/vyzun-logo-hd.png.asset.json";
import { cn } from "@/lib/utils";

const logoUrl = logoAsset.url;

/**
 * Official VYZUN mark. Never recolor, crop or re-draw it.
 * `assembling` renders two clipped halves of the SAME asset so the
 * magnetic-assembly animation always settles into the exact official logo.
 */
export function Logo({
  className,
  assembling = false,
}: {
  className?: string;
  assembling?: boolean;
}) {
  if (!assembling) {
    return (
      <img
        src={logoUrl}
        alt="VYZUN"
        className={cn("select-none rounded-[28%] object-contain", className)}
        draggable={false}
      />
    );
  }

  return (
    <div className={cn("relative anim-snap", className)}>
      {/* Glow sits behind the mark so it never hazes the logo itself. */}
      <div className="anim-pulse-neon pointer-events-none absolute -inset-3 rounded-[32%] bg-gradient-vyzun opacity-0 blur-2xl" />
      <img
        src={logoUrl}
        alt=""
        aria-hidden
        className="anim-shard-left absolute inset-0 h-full w-full rounded-[28%] object-contain"
        style={{ clipPath: "polygon(0 0, 52% 0, 52% 100%, 0 100%)" }}
        draggable={false}
      />
      <img
        src={logoUrl}
        alt="VYZUN"
        className="anim-shard-right absolute inset-0 h-full w-full rounded-[28%] object-contain"
        style={{ clipPath: "polygon(52% 0, 100% 0, 100% 100%, 52% 100%)" }}
        draggable={false}
      />
    </div>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display text-gradient font-bold tracking-tight", className)}>
      VYZUN
    </span>
  );
}
