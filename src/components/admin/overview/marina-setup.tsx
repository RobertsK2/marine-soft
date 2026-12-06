import { setChecklistDismissed } from "@/app/dashboard/onboarding-actions";
import { countBerths } from "@/domain/berths/repository";
import { getMarinaProfile } from "@/domain/marina-profile/repository";
import { marinaSetupSteps } from "@/domain/onboarding/model";
import { getOnboardingProgress } from "@/domain/onboarding/repository";
import { captureServerError } from "@/lib/monitoring/server";
import { createClient } from "@/lib/supabase/server";
import { MarinaSetupPanel } from "./marina-setup-panel";
import { SetupActionForm } from "./setup-action-form";
import styles from "./marina-setup.module.css";

export async function MarinaSetup({ marinaId }: { marinaId: string }) {
  const supabase = await createClient();
  const data = await Promise.all([
    getMarinaProfile(supabase, marinaId),
    getOnboardingProgress(supabase, marinaId),
    countBerths(supabase, marinaId),
  ]).catch((error: unknown) => {
    captureServerError(error, { operation: "marina_onboarding_read" });
    return null;
  });
  if (!data) return <p className={styles.sidebarStatus} role="status">Marina setup could not be loaded.</p>;
  const [profile, progress, berthCount] = data;

  if (progress?.dismissed_at) {
    return (
      <div className={styles.sidebarStatus}>
        <SetupActionForm action={setChecklistDismissed.bind(null, false)} label="Show setup checklist" />
      </div>
    );
  }
  return (
    <MarinaSetupPanel steps={marinaSetupSteps(profile, berthCount, progress)}>
      <SetupActionForm action={setChecklistDismissed.bind(null, true)} label="Dismiss checklist" />
    </MarinaSetupPanel>
  );
}
