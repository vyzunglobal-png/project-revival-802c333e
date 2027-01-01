import { describe, expect, it } from "vitest";
import { HINT_CREDIT_PACKS, PIN_HINT, VIBE_BOOST, VIP_HALO, ALL_PRODUCTS, CHECKOUT_DISCLAIMER, MIN_CARD_CHARGE_CENTS, PLATINUM_CREATOR, PLATINUM_PASS, SPOTLIGHT_TIERS, SUPPORTER_ITEMS, SURPRISE_PACK, MATCH_REVEAL, hintUnlockMode, productPrice } from "@/lib/pricing";
import { perksFor } from "@/lib/entitlements";
import { HINT_OPTIONS, hintCents, hintMode } from "@/lib/campus-pins";

describe("payment safety", () => {
  it("never charges a card less than $0.99", () => {
    expect(MIN_CARD_CHARGE_CENTS).toBe(99);
    expect(ALL_PRODUCTS.filter((product) => product.cents < 99)).toEqual([]);
  });
  it("offers exactly No hint, Free Teaser Hint and Locked Mystery Hint ($0.99 to unlock)", () => {
    expect(HINT_OPTIONS.map((o) => `${o.label} · ${o.tag}`)).toEqual(["No hint · Free", "Free Teaser Hint · Free", "Locked Mystery Hint ($0.99 to unlock) · Paid"]);
    expect(HINT_OPTIONS.map((o) => hintCents(o.mode))).toEqual([null, 0, 99]);
    expect([null, 0, 99].map(hintMode)).toEqual(["none", "teaser", "locked"]);
    expect(HINT_OPTIONS.some((o) => /\$0\.(10|25|50)/.test(o.label))).toBe(false);
  });
  it("prices the hint unlock, credit bundles, Vibe Boost and VIP Halo", () => {
    expect(productPrice(PIN_HINT)).toBe("$0.99");
    expect(HINT_CREDIT_PACKS.map((p) => `${p.credits} Hint Credits · ${productPrice(p)}`)).toEqual(["5 Hint Credits · $2.99", "15 Hint Credits · $6.99"]);
    expect(`${VIBE_BOOST.name} · ${productPrice(VIBE_BOOST)}`).toBe("Vibe Boost · $1.99");
    expect(`${VIP_HALO.name} · ${productPrice(VIP_HALO)}`).toBe("VIP Halo · $4.99/mo");
    expect([PIN_HINT, VIBE_BOOST, VIP_HALO, ...HINT_CREDIT_PACKS].every((p) => p.blurb.includes("no user payouts"))).toBe(true);
    expect(hintUnlockMode(50)).toBe("teaser");
    expect(hintUnlockMode(99)).toBe("paid");
  });
  it("uses the fixed prices and safe names", () => {
    expect(productPrice(PLATINUM_PASS)).toBe("$19.99/mo");
    expect(productPrice(PLATINUM_CREATOR)).toBe("$49.99/mo");
    expect(`${SURPRISE_PACK.name} · ${productPrice(SURPRISE_PACK)}`).toBe("Surprise Vibe Pack · $1.99");
    expect(productPrice(MATCH_REVEAL)).toBe("$4.99");
    expect(SPOTLIGHT_TIERS.map(productPrice)).toEqual(["$49/day", "$99/day", "$199/day"]);
    expect(SUPPORTER_ITEMS.map((item) => `${item.name} (${productPrice(item)})`)).toEqual(["Support VYZUN Badge ($49)", "Campus Supporter Pass ($199)", "VYZUN Patron Crest ($499)"]);
  });
  it("shows the full checkout disclaimer", () => {
    expect(CHECKOUT_DISCLAIMER).toBe("Digital access activates after verified confirmation. Subscriptions can be canceled anytime before renewal; one-time unlocks are non-refundable once delivered except for billing errors. Support: support@vyzun.app");
  });
});

describe("plan perks", () => {
  it("gives no perks without a plan", () => {
    expect(perksFor(null)).toEqual({ halo: false, skipTeaser: false, adFree: false, verifiedBadge: false, pinHours: 24, pinLimit: 1, spotlightCredit: false, analytics: false, frame: false });
  });
  it("gives Platinum Pass the halo, teaser skip, 48h pins and badge only", () => {
    expect(perksFor("prime")).toEqual({ halo: true, skipTeaser: true, adFree: true, verifiedBadge: true, pinHours: 48, pinLimit: 1, spotlightCredit: false, analytics: false, frame: false });
  });
  it("gives Platinum Creator everything in Pass plus spotlight, analytics, 3 pins and a frame", () => {
    expect(perksFor("prime_creator")).toEqual({ halo: true, skipTeaser: true, adFree: true, verifiedBadge: true, pinHours: 48, pinLimit: 3, spotlightCredit: true, analytics: true, frame: true });
  });
});
