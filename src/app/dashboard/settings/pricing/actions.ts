"use server";

import { updatePricingConfigurationAction as updatePricing } from "@/domain/pricing/action-service";
import type { PricingConfigurationActionState } from "@/domain/pricing/types";
import { revalidatePath } from "next/cache";
import { getAuthorizationContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

import { parsePricingConfigurationForm } from "@/domain/pricing/validation";
import type { PricingConfigurationInput } from "@/domain/pricing/types";
import type { Json } from "@/types/database";

export async function savePricingSettings(pricingVersion: string | null, methodsVersion: string,
  original: PricingConfigurationInput, form: FormData) {
  const context = await getAuthorizationContext();
  if (context?.role !== "marina_admin") return { status: "error", message: "Verified administrator access required." } as const;
  const parsed = parsePricingConfigurationForm(form);
  if (!parsed.success) return { status: "error", fieldErrors: parsed.errors, message: "Review the highlighted settings." } as const;
  const online = form.get("onlinePayment") === "on";
  const atMarina = form.get("payAtMarina") === "on";
  if (!online && !atMarina) return { status: "error", message: "Keep at least one payment method enabled." } as const;
  const client = await createClient();
  const { data, error } = await client.rpc("save_marina_pricing_settings", {
    target_marina_id: context.marinaId, pricing_version: pricingVersion, methods_version: methodsVersion,
    original_configuration: pricingVersion ? original as Json : null,
    requested_configuration: parsed.data as Json, online, at_marina: atMarina,
  }).single();
  if (error || !data) return { status: "error", message: error?.code === "PT409"
    ? "Settings changed since you opened this page. Reload to review the latest values."
    : "Unable to save settings. Check your access and try again." } as const;
  revalidatePath("/dashboard", "layout");
  revalidatePath(`/marina/${context.marinaSlug}`);
  return { status: "success", configuration: parsed.data, pricingVersion: data.updated_pricing,
    methodsVersion: data.updated_methods } as const;
}

export type { PricingConfigurationActionState } from "@/domain/pricing/types";

export async function updatePricingConfigurationAction(
  expectedUpdatedAt: string | null,
  state: PricingConfigurationActionState,
  formData: FormData,
) {
  return updatePricing(expectedUpdatedAt, state, formData);
}

export type PaymentMethodsActionState = { status: "idle" | "success" | "error"; message?: string };

export async function updatePaymentMethodsAction(expectedUpdatedAt: string, _state: PaymentMethodsActionState, data: FormData): Promise<PaymentMethodsActionState> {
  const context = await getAuthorizationContext();
  if (context?.role !== "marina_admin") return { status: "error", message: "Marina admin access is required." };
  const online = data.get("onlinePayment") === "on";
  const atMarina = data.get("payAtMarina") === "on";
  if (!online && !atMarina) return { status: "error", message: "Keep at least one payment method enabled." };
  const { data: updated, error } = await (await createClient()).from("marinas")
    .update({ accepts_online_payment: online, accepts_pay_at_marina: atMarina })
    .eq("id", context.marinaId).eq("updated_at", expectedUpdatedAt).select("id").maybeSingle();
  if (error || !updated) return { status: "error", message: "Payment methods could not be saved. Refresh and try again." };
  revalidatePath("/dashboard", "layout");
  revalidatePath(`/marina/${context.marinaSlug}`);
  return { status: "success", message: "Accepted booking payment methods updated." };
}
