"use client";

import { LoaderCircle } from "lucide-react";
import { startTransition, useActionState, useId, useState, type FormEvent } from "react";
import type { BerthStatusActionState } from "@/app/dashboard/berths/actions";
import { BERTH_STATUSES, type BerthStatus } from "@/domain/berths/types";
import styles from "./berth-details-panel.module.css";

const initialState: BerthStatusActionState = { status: "idle" };
const STATUS_LABELS: Record<BerthStatus, string> = {
  available: "Available",
  blocked: "Blocked",
  out_of_service: "Out of service",
};

export function BerthMapStatusForm({
  action,
  status,
}: {
  action: (state: BerthStatusActionState, formData: FormData) => Promise<BerthStatusActionState>;
  status: BerthStatus;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const [draft, setDraft] = useState<BerthStatus | null>(null);
  const selectId = useId();
  const selectedStatus = draft ?? status;
  const canUpdate = selectedStatus !== status && BERTH_STATUSES.includes(selectedStatus);
  const impact = state.impact?.requestedStatus === selectedStatus && canUpdate ? state.impact : undefined;

  function submitStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !canUpdate) return;

    // Keep the draft in the selector when the action returns an outage preview.
    const formData = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(formData));
  }

  return (
    <form onSubmit={submitStatus} className={styles.statusForm}>
      <div className={styles.controls}>
        <div className="form-field">
          <label htmlFor={selectId}>Operational status</label>
          <select
            disabled={pending}
            id={selectId}
            name="status"
            onChange={(event) => {
              const nextStatus = event.currentTarget.value as BerthStatus;
              if (BERTH_STATUSES.includes(nextStatus)) setDraft(nextStatus);
            }}
            value={selectedStatus}
          >
            {BERTH_STATUSES.map((value) => (
              <option key={value} value={value}>{STATUS_LABELS[value]}</option>
            ))}
          </select>
        </div>
        <button className={styles.primary} disabled={pending || !canUpdate} type="submit">
          {pending ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
          {pending ? "Updating..." : "Update status"}
        </button>
      </div>
      {impact ? (
        <div className={`berth-impact-warning ${styles.warning}`} role="alert">
          <strong>Operational conflict — {impact.affectedCount} booking{impact.affectedCount === 1 ? "" : "s"}</strong>
          <p>{state.message}</p>
          <ul>
            {impact.affectedBookings.map((booking) => (
              <li key={booking.bookingId}>
                <a href={`/dashboard/bookings/${booking.bookingId}`}>{booking.reference}</a>
                <span>{booking.arrivalDate} → {booking.departureDate}</span>
                <small>{booking.berthOptions.length > 0 ? `${booking.berthOptions.length} valid alternative${booking.berthOptions.length === 1 ? "" : "s"}` : "No valid alternative"}</small>
              </li>
            ))}
          </ul>
          <button className={styles.secondary} disabled={pending} name="confirmImpact" type="submit" value="true">
            Confirm outage, leave bookings unresolved
          </button>
        </div>
      ) : null}
      {state.message && state.status !== "impact" ? (
        <p className={`form-message form-${state.status}`} role={state.status === "error" ? "alert" : "status"}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
