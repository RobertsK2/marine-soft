import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { BerthMapStatusForm } from "@/components/marina-map/berth-status-form";
import { formatMetres } from "@/domain/berths/formatting";
import { formatBookingDate } from "@/domain/bookings/formatting";
import type { MappedBerth, MapDisplayStatus } from "@/domain/marina-map/types";
import type { BerthStatusActionState } from "@/app/dashboard/berths/actions";
import styles from "./berth-details-panel.module.css";

const STATUS_LABELS: Record<MapDisplayStatus, string> = {
  available: "Available",
  reserved: "Reserved",
  occupied: "Occupied",
  unavailable: "Unavailable",
};

type StatusAction = (
  berthId: string,
  state: BerthStatusActionState,
  formData: FormData,
) => Promise<BerthStatusActionState>;

export function BerthDetailsPanel({
  mappedBerth,
  updateStatusAction,
  onClose,
}: {
  mappedBerth: MappedBerth | null;
  updateStatusAction?: StatusAction;
  onClose?: () => void;
}) {
  const headingId = useId();

  if (!mappedBerth) {
    return (
      <aside className={styles.panel} aria-labelledby={headingId}>
        <h2 id={headingId} className={styles.emptyHeading}>Select a berth</h2>
        <p className={styles.muted}>Select a berth on the map to view its details.</p>
      </aside>
    );
  }

  const { berth, assignments, displayStatus } = mappedBerth;
  return (
    <aside className={styles.panel} aria-labelledby={headingId}>
      <header className={styles.heading}>
        <div>
          <h2 id={headingId}>Berth {berth.code}</h2>
          {berth.zone ? <p className={styles.muted}>{berth.zone}</p> : null}
        </div>
        <span className={`${styles.status} ${styles[displayStatus]}`}>
          {STATUS_LABELS[displayStatus]}
        </span>
        {onClose ? (
          <button className={styles.close} type="button" onClick={onClose} aria-label="Close berth details">
            <X size={18} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      <dl className={styles.dimensions} aria-label="Vessel dimensions">
        <div><dt>Maximum length</dt><dd>{formatMetres(berth.max_length_m)}</dd></div>
        <div><dt>Maximum beam</dt><dd>{formatMetres(berth.max_beam_m)}</dd></div>
        <div><dt>Maximum draft</dt><dd>{formatMetres(berth.max_draft_m)}</dd></div>
      </dl>
      <dl className={styles.settings} aria-label="Assignment settings">
        <div><dt>Assignment priority</dt><dd>{berth.priority} <small>Lower numbers first</small></dd></div>
        <div><dt>Smaller vessels</dt><dd>{berth.allow_smaller_vessels ? "Allowed" : "Not allowed"}</dd></div>
      </dl>
      <section className={styles.bookings}>
        <h3>Bookings</h3>
        {assignments.length ? (
          <ul className={styles.assignments}>
            {assignments.map((assignment) => (
              <li key={assignment.bookingId}>
                <Link href={`/dashboard/bookings/${assignment.bookingId}`}>
                  <strong>{assignment.reference}</strong>
                  <span>
                    <time dateTime={assignment.arrivalDate}>{formatBookingDate(assignment.arrivalDate)}</time>
                    {" to "}
                    <time dateTime={assignment.departureDate}>{formatBookingDate(assignment.departureDate)}</time>
                  </span>
                  <span>{assignment.status === "checked_in" ? "Occupied" : "Reserved"}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className={styles.muted}>No bookings assigned.</p>}
      </section>
      <footer className={styles.actions}>
        {updateStatusAction ? (
          <BerthMapStatusForm
            action={updateStatusAction.bind(null, berth.id)}
            status={berth.status}
          />
        ) : (
          <p className={styles.muted}>Only marina admins can change the operational status.</p>
        )}
        <Link className={styles.record} href={`/dashboard/berths/${berth.id}`}>
          Open full berth record <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </footer>
    </aside>
  );
}
