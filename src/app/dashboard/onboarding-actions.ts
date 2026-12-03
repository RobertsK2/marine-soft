"use server";

import { revalidatePath } from "next/cache";
import type { BookingActionState } from "@/domain/bookings/action-service";
import { validateBookingInput } from "@/domain/bookings/validation";
import type { SetupActionState } from "@/domain/onboarding/model";
import { getAuthorizationContext } from "@/lib/auth/session";
import { captureServerError } from "@/lib/monitoring/server";
import { createPrivilegedClient } from "@/lib/supabase/privileged";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

async function getOnboardingAdmin() {
  const context = await getAuthorizationContext();
  if (context?.role !== "marina_admin") return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || data?.claims?.sub !== context.userId || data?.claims?.aal !== "aal2") return null;
  return { context };
}

export async function setChecklistDismissed(dismissed: boolean): Promise<SetupActionState> {
  try {
    const admin = await getOnboardingAdmin();
    if (!admin) return { status: "error", message: "Verified marina admin access is required." };
    const { error } = await createPrivilegedClient().from("marina_onboarding").upsert({
      marina_id: admin.context.marinaId,
      dismissed_at: dismissed ? new Date().toISOString() : null,
    });
    if (error) throw error;
    revalidatePath("/dashboard");
    return { status: "success" };
  } catch (error) {
    captureServerError(error, { operation: "marina_onboarding_dismissal" });
    return { status: "error", message: "The checklist preference could not be saved. Try again." };
  }
}

export async function confirmSetup(
  step: "pricing" | "payments", expectedUpdatedAt: string, expectedConfiguration: Json,
): Promise<SetupActionState> {
  try {
    const admin = await getOnboardingAdmin();
    if (!admin) return { status: "error", message: "Verified marina admin access is required." };
    if (step !== "pricing" && step !== "payments") {
      return { status: "error", message: "Choose a checklist step to confirm." };
    }
    const stale = { status: "error", message: "Settings changed. Reload and review the saved settings before confirming." } as const;
    if (typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt))) return stale;

    const { data, error } = await createPrivilegedClient().rpc("confirm_marina_onboarding_step", {
      target_marina_id: admin.context.marinaId,
      target_actor_id: admin.context.userId,
      target_step: step,
      expected_updated_at: expectedUpdatedAt,
      expected_configuration: expectedConfiguration,
    });
    if (error) throw error;
    if (data === "stale") return stale;
    if (data === "incomplete") {
      return { status: "error", message: "Save pricing with a rate for every season before confirming." };
    }
    if (data === "unauthorized") return { status: "error", message: "Verified marina admin access is required." };
    if (data !== "saved") throw new Error("Onboarding confirmation was not saved.");

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/settings/pricing");
    return { status: "success" };
  } catch (error) {
    captureServerError(error, { operation: "marina_onboarding_confirmation" });
    return { status: "error", message: "The confirmation could not be saved. Try again." };
  }
}

export async function createBookingRehearsal(
  _state: BookingActionState, form: FormData,
): Promise<BookingActionState> {
  try {
    const admin = await getOnboardingAdmin();
    if (!admin) return { status: "error", message: "Verified marina admin access is required." };

    const validation = validateBookingInput({
      arrivalDate: form.get("arrivalDate"),
      departureDate: form.get("departureDate"),
      vesselLengthM: form.get("vesselLengthM"),
      vesselBeamM: form.get("vesselBeamM"),
      vesselDraftM: form.get("vesselDraftM"),
      customerName: "Rehearsal guest",
      customerEmail: "rehearsal@example.test",
      customerPhone: "00000",
    }, { optionalTimes: true });
    if (!validation.success) return { status: "error", fieldErrors: validation.errors };

    const { context } = admin;
    const stay = validation.data;
    const { data, error } = await createPrivilegedClient().rpc("record_marina_booking_rehearsal", {
      target_marina_id: context.marinaId, target_actor_id: context.userId,
      requested_arrival: stay.arrivalDate, requested_departure: stay.departureDate,
      requested_length_m: stay.vesselLengthM, requested_beam_m: stay.vesselBeamM, requested_draft_m: stay.vesselDraftM,
    }).single();
    if (error) throw error;
    if (data.outcome === "invalid") {
      return { status: "error", message: "Choose an arrival from today through the next 730 days and a stay of 1–365 nights. Check the vessel dimensions." };
    }
    if (data.outcome === "unavailable") {
      return { status: "error", message: "No suitable capacity is available for these dates and vessel dimensions." };
    }
    if (data.outcome === "unauthorized") return { status: "error", message: "Verified marina admin access is required." };
    if (data.outcome !== "saved" || !data.rehearsal_id) throw new Error("Rehearsal ID was not returned.");

    revalidatePath("/dashboard");
    return { status: "success", message: "Test booking completed. No capacity was reserved." };
  } catch (error) {
    captureServerError(error, { operation: "marina_onboarding_booking_rehearsal" });
    return { status: "error", message: "The test booking could not be completed. Try again." };
  }
}
