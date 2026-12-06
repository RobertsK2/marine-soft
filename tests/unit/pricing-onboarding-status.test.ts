import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import PricingSettingsPage from "@/app/dashboard/settings/pricing/page";
import { getOnboardingProgress } from "@/domain/onboarding/repository";

vi.mock("@/app/dashboard/settings/pricing/actions", () => ({ savePricingSettings: vi.fn() }));
vi.mock("@/components/dashboard-navigation", () => ({
  GuardedLink: ({ children }: { children: ReactNode }) => children,
  useDirtyNavigation: vi.fn(),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/domain/pricing/repository", () => ({ loadPricingConfiguration: async () => null }));
vi.mock("@/domain/onboarding/repository", () => ({ getOnboardingProgress: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireMarinaMembership: async () => ({ role: "marina_admin", marinaId: "marina" }),
}));
vi.mock("@/lib/monitoring/server", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({
      single: async () => ({
        data: { accepts_online_payment: true, accepts_pay_at_marina: false, updated_at: "2026-11-27T00:00:00Z" },
        error: null,
      }),
    }) }) }),
  }),
}));

it("renders one pricing editor independent of onboarding status", async () => {
  const html = renderToStaticMarkup(await PricingSettingsPage());
  expect(html.match(/<form\b/g)).toHaveLength(1);
  expect(html.match(/type="submit"/g)).toHaveLength(1);
  expect(html).toContain("Accepted payment methods");
  expect(html).toContain("Save changes");
  expect(html).not.toMatch(/Confirm pricing reviewed|Confirm payment methods reviewed|Unsaved changes/);
  expect(getOnboardingProgress).not.toHaveBeenCalled();
});
