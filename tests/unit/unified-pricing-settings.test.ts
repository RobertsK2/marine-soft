import { beforeEach, expect, it, vi } from "vitest";
import { savePricingSettings } from "@/app/dashboard/settings/pricing/actions";
import type { PricingConfigurationInput } from "@/domain/pricing/types";

const { context, rpc, single, refresh } = vi.hoisted(() => ({
  context: vi.fn(), rpc: vi.fn(), single: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/domain/pricing/action-service", () => ({ updatePricingConfigurationAction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: refresh }));
vi.mock("@/lib/auth/session", () => ({ getAuthorizationContext: context }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

const pricing: PricingConfigurationInput = {
  currency: "EUR", model: "per_meter", taxBehavior: "inclusive", taxRateBps: 2100, fees: [],
  seasons: [{ name: "Summer", startsOn: "2027-05-01", endsOn: "2027-09-01", lengthRates: [], meterRateMinor: 120 }],
};
function form() {
  const values = new FormData();
  values.set("configuration", JSON.stringify(pricing));
  values.set("onlinePayment", "on");
  values.set("marinaId", "another-marina");
  return values;
}
beforeEach(() => {
  vi.clearAllMocks();
  context.mockResolvedValue({ role: "marina_admin", marinaId: "A", marinaSlug: "pilot" });
  rpc.mockReturnValue({ single });
});
it.each([null, { role: "marina_staff" }])("requires an authorized administrator (%j)", async actor => {
  context.mockResolvedValue(actor);
  expect(await savePricingSettings("p1", "m1", pricing, form())).toMatchObject({ status: "error" });
  expect(rpc).not.toHaveBeenCalled();
});
it("returns pricing validation errors without writing payment methods or progress", async () => {
  const values = form();
  values.set("configuration", JSON.stringify({ ...pricing, seasons: [] }));
  expect(await savePricingSettings("p1", "m1", pricing, values)).toMatchObject({
    status: "error", fieldErrors: { seasons: expect.any(String) },
  });
  expect(rpc).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
it("writes through one tenant-scoped RPC and refreshes the dashboard layout", async () => {
  single.mockResolvedValue({ data: { updated_pricing: "p2", updated_methods: "m2" }, error: null });
  expect(await savePricingSettings("p1", "m1", pricing, form())).toMatchObject({ status: "success", methodsVersion: "m2" });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("save_marina_pricing_settings", {
    target_marina_id: "A", original_configuration: pricing, requested_configuration: pricing,
    pricing_version: "p1", methods_version: "m1", online: true, at_marina: false,
  });
  expect(refresh).toHaveBeenCalledWith("/dashboard", "layout");
});
it("rejects missing payment methods before persistence", async () => {
  const values = form();
  values.delete("onlinePayment");
  expect(await savePricingSettings("p1", "m1", pricing, values)).toMatchObject({ status: "error" });
  expect(rpc).not.toHaveBeenCalled();
});
it("reports conflicts without advancing either baseline", async () => {
  single.mockResolvedValue({ data: null, error: { code: "PT409" } });
  expect(await savePricingSettings("p1", "m1", pricing, form())).toEqual({
    status: "error", message: "Settings changed since you opened this page. Reload to review the latest values.",
  });
  expect(refresh).not.toHaveBeenCalled();
});
