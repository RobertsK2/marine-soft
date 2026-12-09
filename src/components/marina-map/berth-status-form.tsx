"use client";

import { LoaderCircle } from "lucide-react";
import { useActionState, useId } from "react";
import { useFormStatus } from "react-dom";
import type { BerthStatusActionState } from "@/app/dashboard/berths/actions";
import { BERTH_STATUSES, type BerthStatus } from "@/domain/berths/types";
import styles from "./berth-details-panel.module.css";

const initialState: BerthStatusActionState = { status: "idle" };
const STATUS_LABELS: Record<BerthStatus, string> = {
  available: "Available",
  blocked: "Blocked",
  out_of_service: "Out of service",
};

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className={styles.primary} disabled={pending} type="submit">
      {pending ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
      {pending ? "Updating..." : "Update status"}
    </button>
  );
}

export function BerthMapStatusForm({
  action,
  status,
}: {
  action: (state: BerthStatusActionState, formData: FormData) => Promise<BerthStatusActionState>;
  status: BerthStatus;
}) {
  const [state, formAction] = useActionState(action, initialState);
  const selectId = useId();
  return (
    <form action={formAction} className={styles.statusForm}>
      <div className={styles.controls}>
        <div className="form-field">
          <label htmlFor={selectId}>Operational status</label>
          <select defaultValue={status} id={selectId} name="status">
            {BERTH_STATUSES.map((value) => (
              <option key={value} value={value}>{STATUS_LABELS[value]}</option>
            ))}
          </select>
        </div>
        <SubmitButton />
      </div>
      {state.status === "impact" && state.impact ? (
        <div className={`berth-impact-warning ${styles.warning}`} role="alert">
          <strong>Operational conflict — {state.impact.affectedCount} booking{state.impact.affectedCount === 1 ? "" : "s"}</strong>
          <p>{state.message}</p>
          <ul>
            {state.impact.affectedBookings.map((booking) => (
              <li key={booking.bookingId}>
                <a href={`/dashboard/bookings/${booking.bookingId}`}>{booking.reference}</a>
                <span>{booking.arrivalDate} → {booking.departureDate}</span>
                <small>{booking.berthOptions.length > 0 ? `${booking.berthOptions.length} valid alternative${booking.berthOptions.length === 1 ? "" : "s"}` : "No valid alternative"}</small>
              </li>
            ))}
          </ul>
          <input name="confirmImpact" type="hidden" value="true" />
          <button className={styles.secondary} type="submit">Confirm outage, leave bookings unresolved</button>
        </div>
      ) : null}
      {state.message ? (
        <p className={`form-message form-${state.status}`} role={state.status === "error" || state.status === "impact" ? "alert" : "status"}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
