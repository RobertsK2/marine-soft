import { describe, expect, it } from "vitest";
import { hasSavedPricing, marinaSetupSteps } from "@/domain/onboarding/model";
import type { PricingCatalog } from "@/domain/pricing/types";

const profile = { name: "Marina A", slug: "marina-a", timezone: "Europe/Riga", public_description: "Visitor berths." };

describe("marina setup steps", () => {
  it("starts a configured marina at two steps, independent of pricing or payment defaults", () => {
    expect(marinaSetupSteps(profile, 1, null).map((step) => step.complete))
      .toEqual([true, true, false, false, false]);
  });

  it("derives profile and inventory readiness from the current records", () => {
    for (const incomplete of [
      null, { ...profile, name: " " }, { ...profile, slug: "" },
      { ...profile, timezone: "Unknown" }, { ...profile, public_description: " " },
    ]) {
      expect(marinaSetupSteps(incomplete, 1, null)[0].complete).toBe(false);
    }
    expect(marinaSetupSteps(profile, 0, null)[1].complete).toBe(false);
  });

  it("preserves each saved step independently from dismissal", () => {
    const date = "2026-11-27T00:00:00Z";
    expect(marinaSetupSteps(profile, 1, {
      pricing_reviewed_at: date, payments_reviewed_at: null, dismissed_at: date, rehearsal_id: "rehearsal",
    }).map(({ complete }) => complete)).toEqual([true, true, true, false, true]);
  });

  it("requires a saved rate for each season in the selected pricing model", () => {
    const season = { id: "season", name: "Season", startsOn: "2027-01-01", endsOn: "2028-01-01", lengthRates: [], meterRateMinor: 0 };
    const pricing: PricingCatalog = { currency: "EUR", model: "per_meter", taxBehavior: "exclusive", taxRateBps: 2100, seasons: [season], fees: [] };
    expect(hasSavedPricing(null)).toBe(false);
    expect(hasSavedPricing({ ...pricing, seasons: [] })).toBe(false);
    expect(hasSavedPricing(pricing)).toBe(true);
    expect(hasSavedPricing({ ...pricing, seasons: [season, { ...season, meterRateMinor: null }] })).toBe(false);
    expect(hasSavedPricing({ ...pricing, model: "length_interval" })).toBe(false);
    expect(hasSavedPricing({ ...pricing, model: "length_interval", seasons: [
      { ...season, meterRateMinor: null, lengthRates: [{ minLengthM: 0, maxLengthM: 12, nightlyRateMinor: 1000 }] },
    ] })).toBe(true);
  });
});
