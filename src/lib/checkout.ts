import { CHECKOUT_LIVE } from "@/lib/pricing";

export type Receipt = { id: string; title: string; price: string; paidAt: string };
/** `preview` means no payment provider is connected: nothing is charged and nothing unlocks. */
export type CheckoutResult = { state: "preview" } | { state: "paid"; receipt: Receipt } | { state: "failed"; message: string };
export const CHECKOUT_PREVIEW_NOTICE = "Preview mode: live payment keys aren't connected yet. No card is charged and nothing unlocks.";

/**
 * The single place every paid action (hint unlock, Hint Credit bundle, Vibe Boost, VIP Halo, plans) starts a payment.
 * Unlocks are granted only by server payment code after a verified payment, never from this result alone.
 */
export async function startCheckout(_action: { title: string; price: string }): Promise<CheckoutResult> {
  if (!CHECKOUT_LIVE) return { state: "preview" };
  return { state: "failed", message: "Payment couldn't start. Nothing was charged. Try again or contact Support." };
}
