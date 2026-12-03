import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { OnboardingProgress } from "./model";

export async function getOnboardingProgress(
  supabase: SupabaseClient<Database>, marinaId: string,
): Promise<OnboardingProgress | null> {
  const { data, error } = await supabase.from("marina_onboarding")
    .select("pricing_reviewed_at, payments_reviewed_at, dismissed_at, rehearsal_id")
    .eq("marina_id", marinaId)
    .maybeSingle();
  if (error) throw error;
  return data;
}
