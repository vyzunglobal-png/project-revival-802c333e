import { MORNING_RITUAL_TEXT, useShiftCountdown } from "@/lib/use-aura-daily";
import { formatShiftCountdown } from "@/lib/aura-daily";
import { useT } from "@/lib/vyzun-store";

/** Before today's scan the banner only invites a scan: no streak card, score or "Next Aura Shift" countdown. */
export function DailyAuraBanner({ streak, prompt, scanned, fresh, onOpen }: { streak: number; prompt: string | null; scanned: boolean; fresh: boolean; onOpen: () => void }) {
  const t = useT();
  const left = useShiftCountdown();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="aura-banner mb-4 flex w-full items-center gap-3 rounded-[1.4rem] px-4 py-2 text-left tap active:tap-active"
      aria-label={t("banner.title")}
    >
      <span aria-hidden className="aura-flame-icon text-2xl leading-none">{scanned ? "🔥" : "✨"}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 font-display text-sm leading-tight font-bold">
          {t("banner.title")}
          {scanned && fresh && <span className="h-2 w-2 rounded-full bg-magenta" aria-label="New today" />}
        </span>
        <span className="block truncate text-xs leading-tight text-muted-foreground">
          {!scanned ? t("banner.scanFirst") : fresh ? MORNING_RITUAL_TEXT : `🔥 ${streak} · ${prompt ?? ""}`}
        </span>
        {scanned && left !== null && <span className="block text-[11px] leading-tight font-semibold text-cyan" aria-live="off">⏳ Next Aura Shift in {formatShiftCountdown(left)}</span>}
      </span>
      <span className="aura-banner-open shrink-0 rounded-full px-4 py-1 text-sm font-bold">{scanned ? t("banner.open") : t("banner.scan")}</span>
    </button>
  );
}
