import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { setChecklistDismissed } from "@/app/dashboard/onboarding-actions";
import { getMarinaProfile } from "@/domain/marina-profile/repository";
import { marinaSetupSteps } from "@/domain/onboarding/model";
import { getOnboardingProgress } from "@/domain/onboarding/repository";
import { captureServerError } from "@/lib/monitoring/server";
import { createClient } from "@/lib/supabase/server";
import { SetupActionForm } from "./setup-action-form";
import styles from "./marina-setup.module.css";

export async function MarinaSetup({ marinaId, berthCount }: { marinaId: string; berthCount: number }) {
  const supabase = await createClient();
  const data = await Promise.all([
    getMarinaProfile(supabase, marinaId),
    getOnboardingProgress(supabase, marinaId),
  ]).catch((error: unknown) => {
    captureServerError(error, { operation: "marina_onboarding_read" });
    return null;
  });
  if (!data) return <p className={styles.unavailable} role="status">Marina setup could not be loaded.</p>;
  const [profile, progress] = data;

  if (progress?.dismissed_at) {
    return <SetupActionForm action={setChecklistDismissed.bind(null, false)} label="Show setup checklist" />;
  }
  const steps = marinaSetupSteps(profile, berthCount, progress);
  const completed = steps.filter((step) => step.complete).length;
  return (
    <section className={styles.card} aria-labelledby="marina-setup-heading">
      <header className={styles.header}>
        <div>
          <h2 id="marina-setup-heading">Marina setup</h2>
          <p>{completed} of {steps.length} completed{completed === steps.length ? " · Setup complete" : ""}</p>
        </div>
        <SetupActionForm action={setChecklistDismissed.bind(null, true)} label="Dismiss checklist" />
      </header>
      <ul className={styles.steps}>
        {steps.map(({ label, href, complete }) => (
          <li key={label}>
            {complete ? <Check className={styles.check} size={18} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
            {complete ? <span>{label}<span className="sr-only"> completed</span></span> : <Link href={href}>{label}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
