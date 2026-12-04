"use client";

import { Popover } from "@base-ui/react/popover";
import { Check, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import type { marinaSetupSteps } from "@/domain/onboarding/model";
import styles from "./marina-setup.module.css";

const descriptions: Partial<Record<string, string>> = {
  "/dashboard/settings/general": "Add your marina details and public description.",
  "/dashboard/berths": "Add at least one berth to your inventory.",
  "/dashboard/settings/pricing": "Check your seasonal rates and confirm pricing.",
  "/dashboard/settings/pricing#payment-methods": "Choose how guests can pay for their stay.",
  "/dashboard/bookings/new?mode=test": "Try a booking without reserving a berth.",
};

export function MarinaSetupPanel({ steps, children }: {
  steps: ReturnType<typeof marinaSetupSteps>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const progressId = useId();
  const completed = steps.filter((step) => step.complete).length;
  const complete = completed === steps.length;

  return (
    <div className={styles.entry}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          className={styles.trigger}
          aria-label="Marina setup"
          aria-describedby={progressId}
        >
          <span className={styles.summary}>
            <strong>Marina setup</strong>
            <span className={styles.count} aria-hidden="true">{completed}/{steps.length}</span>
          </span>
          <span className={styles.track} aria-hidden="true">
            <span style={{ width: `${completed / steps.length * 100}%` }} />
          </span>
          <span className={styles.continue} aria-hidden="true">
            {complete ? "Review setup" : "Continue setup"}
            <ChevronRight size={14} />
          </span>
        </Popover.Trigger>
        <span id={progressId} className="sr-only">
          {completed} of {steps.length} steps completed.
        </span>
        <Popover.Portal>
          <Popover.Positioner
            className={styles.positioner}
            side="right"
            align="end"
            sideOffset={24}
            collisionPadding={12}
            collisionAvoidance={{ align: "shift", fallbackAxisSide: "end" }}
          >
            <Popover.Popup className={styles.panel}>
              <header className={styles.panelHeader}>
                <div>
                  <Popover.Title className={styles.title}>Marina setup</Popover.Title>
                  <p>{complete ? "Setup complete" : `${completed} of ${steps.length} completed`}</p>
                </div>
                <Popover.Close className={styles.close} aria-label="Close marina setup">
                  <X size={17} aria-hidden="true" />
                </Popover.Close>
              </header>
              <ol className={styles.steps} role="list">
                {steps.map(({ label, href, complete }, index) => (
                  <li key={href}>
                    <Link href={href} className={styles.step} onNavigate={() => setOpen(false)}>
                      <span className={complete ? styles.check : styles.number} aria-hidden="true">
                        {complete ? <Check size={15} /> : index + 1}
                      </span>
                      <span className={styles.stepText}>
                        <strong>{label}</strong>
                        <span>{complete ? "Completed" : descriptions[href]}</span>
                      </span>
                      <ChevronRight size={15} className={styles.chevron} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ol>
              <footer className={styles.panelFooter}>{children}</footer>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
