import { isSupportedIanaTimezone } from "@/domain/marina-profile/validation";
import type { MarinaProfile } from "@/domain/marina-profile/types";
import type { PricingCatalog } from "@/domain/pricing/types";
import type { Database } from "@/types/database";

export type OnboardingProgress = Pick<Database["public"]["Tables"]["marina_onboarding"]["Row"],
  "pricing_reviewed_at" | "payments_reviewed_at" | "dismissed_at" | "rehearsal_id">;

export type SetupActionState = { status: "idle" | "success" | "error"; message?: string };

export function hasSavedPricing(pricing: PricingCatalog | null) {
  return Boolean(pricing?.seasons.length && pricing.seasons.every((season) =>
    pricing.model === "per_meter" ? season.meterRateMinor !== null : season.lengthRates.length > 0));
}

export function marinaSetupSteps(
  profile: Pick<MarinaProfile, "name" | "slug" | "timezone" | "public_description"> | null,
  berthCount: number,
  progress: OnboardingProgress | null,
) {
  return [
    { label: "Marina profile", description: "Add your marina details and public description.", href: "/dashboard/settings/general", complete: Boolean(
      profile?.name.trim() && profile.slug.trim() && isSupportedIanaTimezone(profile.timezone) &&
      profile.public_description?.trim(),
    ) },
    { label: "Berths configured", description: "Add at least one berth to your inventory.", href: "/dashboard/berths", complete: berthCount > 0 },
    { label: "Review pricing", description: "Review your seasonal rates and save your settings.", href: "/dashboard/settings/pricing", complete: Boolean(progress?.pricing_reviewed_at) },
    { label: "Configure payments", description: "Choose how guests can pay for their stay.", href: "/dashboard/settings/pricing#payment-methods", complete: Boolean(progress?.payments_reviewed_at) },
    { label: "Create your first test booking", description: "Try a booking without reserving a berth.", href: "/dashboard/bookings/new?mode=test", complete: Boolean(progress?.rehearsal_id) },
  ];
}
