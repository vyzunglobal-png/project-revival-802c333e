import { useEffect, useState } from "react";
import { CheckCircle2, FlaskConical, Loader2, Lock, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHECKOUT_DISCLAIMER, CHECKOUT_LIVE } from "@/lib/pricing";
import { openSupport } from "@/lib/support";
import { CHECKOUT_PREVIEW_NOTICE, startCheckout, type CheckoutResult } from "@/lib/checkout";
import { ErrorBoundary } from "./ErrorBoundary";

export type PaidAction = {
  title: string;
  price: string;
  description: string;
  /** Why this can't be paid for right now (for example, no verified mutual match). Pay stays locked while set. */
  blocked?: string;
};

/**
 * One shared checkout sheet for every real-money action.
 * Payment is always confirmed by the server; nothing unlocks on the device alone.
 */
export function PaidActionSheet({ action, onClose }: { action: PaidAction | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckoutResult | null>(null);
  const title = action?.title;
  useEffect(() => { setBusy(false); setResult(null); }, [title]);
  if (!action) return null;
  const receipt = result?.state === "paid" ? result.receipt : null;
  async function payNow(item: PaidAction) {
    setBusy(true); setResult(null);
    try { setResult(await startCheckout(item)); }
    catch { setResult({ state: "failed", message: "Payment couldn't start. Nothing was charged. Try again or contact Support." }); }
    finally { setBusy(false); }
  }
  return (
    <div
      className="fixed inset-0 z-[70] flex items-end vz-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={action.title}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card vz-modal-surface mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] animate-in slide-in-from-bottom"
      >
        <ErrorBoundary label="Checkout">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">Checkout</p>
              <h2 className="mt-1 font-display text-xl font-semibold">{action.title}</h2>
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close" className="shrink-0">
              <X className="h-5 w-5" />
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{action.description}</p>
          <p className="mt-5 font-display text-3xl font-bold text-gradient">{action.price}</p>

          {/* The payment provider's hosted checkout is mounted into this slot. */}
          <div id="vyzun-hosted-checkout" data-hosted-checkout aria-label="Hosted checkout" className="mt-5 grid min-h-24 place-items-center rounded-xl border border-dashed border-glass-border px-4 py-5 text-center">
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald" />
              {CHECKOUT_LIVE ? "Secure hosted checkout" : "Hosted Checkout — secure card payment opens here once payments are switched on."}
            </p>
          </div>

          {!CHECKOUT_LIVE && <p className="mt-3 flex items-start gap-2 rounded-xl border border-gold/50 px-3 py-2 text-xs font-semibold"><FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" /><span>{CHECKOUT_PREVIEW_NOTICE}</span></p>}
          {action.blocked && <p role="status" className="mt-3 rounded-xl border border-glass-border px-3 py-2 text-center text-xs font-semibold">{action.blocked}</p>}
          {receipt
            ? <div role="status" className="mt-3 rounded-xl border border-emerald/50 px-4 py-3 text-sm">
                <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald" />Payment confirmed</p>
                <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <dt>Item</dt><dd className="break-words text-foreground">{receipt.title}</dd>
                  <dt>Paid</dt><dd className="text-foreground">{receipt.price}</dd>
                  <dt>Date</dt><dd className="text-foreground">{new Date(receipt.paidAt).toLocaleString()}</dd>
                  <dt>Receipt</dt><dd className="break-all text-foreground">{receipt.id}</dd>
                </dl>
                <Button className="mt-3 w-full" variant="outline" onClick={onClose}>Done</Button>
              </div>
            : <Button
                disabled={!!action.blocked || busy}
                aria-busy={busy}
                onClick={() => void payNow(action)}
                className="mt-3 h-auto w-full whitespace-normal rounded-xl bg-gradient-vyzun py-3 font-semibold text-primary-foreground disabled:opacity-60"
              >
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Opening secure checkout…</> : <><Lock className="h-4 w-4" /> Pay {action.price}</>}
              </Button>}
          {result?.state === "preview" && <p role="status" className="mt-3 rounded-xl border border-glass-border px-3 py-2 text-center text-xs font-semibold">Preview only — nothing was charged and nothing was unlocked.</p>}
          {result?.state === "failed" && <p role="alert" className="mt-3 rounded-xl border border-destructive/60 px-3 py-2 text-center text-xs font-semibold text-destructive">{result.message}</p>}
          <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">{CHECKOUT_DISCLAIMER}</p>
          <button type="button" onClick={() => openSupport(`Billing question: ${action.title}`)} className="mx-auto mt-2 block text-xs font-semibold text-cyan underline-offset-2 hover:underline">Contact Support</button>
        </ErrorBoundary>
      </div>
    </div>
  );
}
