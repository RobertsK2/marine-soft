import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import PricingSettingsPage from "@/app/dashboard/settings/pricing/page";
import { getOnboardingProgress } from "@/domain/onboarding/repository";

vi.mock("@/app/dashboard/settings/pricing/actions", () => ({ updatePricingConfigurationAction: vi.fn() }));
vi.mock("@/app/dashboard/onboarding-actions", () => ({ confirmSetup: vi.fn() }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/admin/overview/setup-action-form", () => ({
  SetupActionForm: ({ label }: { label: string }) => createElement("button", null, label),
}));
vi.mock("@/components/pricing/pricing-configuration-form", () => ({ PricingConfigurationForm: () => createElement("div", null, "Pricing editor") }));
vi.mock("@/components/pricing/payment-methods-form", () => ({ PaymentMethodsForm: () => createElement("div", null, "Payment methods editor") }));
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

it("keeps settings editable and reports unknown setup status without exposing the error", async () => {
  vi.mocked(getOnboardingProgress).mockRejectedValue(new Error("private diagnostic detail"));
  const html = renderToStaticMarkup(await PricingSettingsPage());
  expect(html).toContain('role="alert"');
  expect(html).toContain("Marina setup status could not be loaded.");
  expect(html).toContain("Pricing editor");
  expect(html).toContain("Payment methods editor");
  expect(html).not.toMatch(/private diagnostic detail|review confirmed|Confirm pricing reviewed|Confirm payment methods reviewed/);
});

it("treats a successful read with no progress row as unconfirmed", async () => {
  vi.mocked(getOnboardingProgress).mockResolvedValue(null);
  const html = renderToStaticMarkup(await PricingSettingsPage());
  expect(html).toContain("Confirm pricing reviewed");
  expect(html).toContain("Confirm payment methods reviewed");
  expect(html).not.toContain('role="alert"');
});
