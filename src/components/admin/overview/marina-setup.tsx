import { setChecklistDismissed } from "@/app/dashboard/onboarding-actions";
import { GuardedLink } from "@/components/dashboard-navigation";
import { countBerths } from "@/domain/berths/repository";
import { getMarinaProfile } from "@/domain/marina-profile/repository";
import { marinaSetupSteps } from "@/domain/onboarding/model";
import { getOnboardingProgress } from "@/domain/onboarding/repository";
import { captureServerError } from "@/lib/monitoring/server";
import { createClient } from "@/lib/supabase/server";
import { MarinaSetupPanel } from "./marina-setup-panel";
import { SetupActionForm } from "./setup-action-form";
import styles from "./marina-setup.module.css";

export async function MarinaSetup({ marinaId, location = "sidebar" }: { marinaId: string; location?: "sidebar" | "settings" }) {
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
  const steps = marinaSetupSteps(profile, berthCount, progress);
  const complete = steps.every(step => step.complete);

  if (location === "settings") {
    return <details className={styles.review}>
      <summary>Marina setup · {steps.filter(step => step.complete).length} of {steps.length} completed</summary>
      <ul>{steps.map(step => <li key={step.href}>
        <GuardedLink href={step.href}>{step.label}</GuardedLink>
        <span>{step.complete ? "Completed" : "Incomplete"}</span>
      </li>)}</ul>
      {!complete && progress?.dismissed_at
        ? <SetupActionForm action={setChecklistDismissed.bind(null, false)} label="Show setup checklist" />
        : null}
    </details>;
  }
  if (complete) return null;

  if (progress?.dismissed_at) {
    return (
      <div className={styles.sidebarStatus}>
        <SetupActionForm action={setChecklistDismissed.bind(null, false)} label="Show setup checklist" />
      </div>
    );
  }
  return (
    <MarinaSetupPanel steps={steps}>
      <SetupActionForm action={setChecklistDismissed.bind(null, true)} label="Dismiss checklist" />
    </MarinaSetupPanel>
  );
}
