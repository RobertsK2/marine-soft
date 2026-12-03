import { createBookingAction } from "@/app/dashboard/bookings/actions";
import { createBookingRehearsal } from "@/app/dashboard/onboarding-actions";
import { AppShell } from "@/components/app-shell";
import { BookingForm } from "@/components/bookings/booking-form";
import { requireMarinaMembership } from "@/lib/auth/session";
import { getOnboardingProgress } from "@/domain/onboarding/repository";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import shellStyles from "../../overview.module.css";
import styles from "@/components/bookings/create-booking.module.css";

export const metadata = { title: "Create booking" };

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const rehearsal = (await searchParams).mode === "test";
  const context = await requireMarinaMembership(rehearsal ? "/dashboard/bookings/new?mode=test" : "/dashboard/bookings/new");
  if (rehearsal && context.role !== "marina_admin") notFound();
  const progress = rehearsal ? await getOnboardingProgress(await createClient(), context.marinaId) : null;
  const title = rehearsal ? "Create test booking" : "Create manual booking";
  return (
    <AppShell
      className={shellStyles.overview}
      activePage="bookings"
      overviewHeader={<div className={styles.breadcrumb}><Link href="/dashboard/bookings">Bookings</Link><span>/</span><strong>New booking</strong><small>{context.marinaName}</small></div>}
      context={context}
      description={rehearsal ? "Check availability for a practice stay." : "Record a capacity booking without assigning a permanent physical berth."}
      title={title}
      wide
    >
      <Link className={styles.back} href="/dashboard/bookings"><ArrowLeft size={16} aria-hidden="true" />Back to bookings</Link>
      <header className={styles.pageHeading}><h1>{title}</h1><span>{rehearsal ? "Rehearsal" : "Manual entry"}</span></header>
      {progress?.rehearsal_id ? (
        <section className={styles.card} aria-label="Test booking result">
          <p role="status">Test booking completed. No capacity was reserved.</p>
          <Link href="/dashboard">Return to Dashboard</Link>
        </section>
      ) : <BookingForm action={rehearsal ? createBookingRehearsal : createBookingAction.bind(null, crypto.randomUUID())}
        timezone={context.timezone} rehearsal={rehearsal} />}
    </AppShell>
  );
}
