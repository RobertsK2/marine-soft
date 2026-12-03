import { notFound } from "next/navigation";
import { updatePricingConfigurationAction } from "@/app/dashboard/settings/pricing/actions";
import { confirmSetup } from "@/app/dashboard/onboarding-actions";
import { AppShell } from "@/components/app-shell";
import { SetupActionForm } from "@/components/admin/overview/setup-action-form";
import { PricingConfigurationForm } from "@/components/pricing/pricing-configuration-form";
import { PaymentMethodsForm } from "@/components/pricing/payment-methods-form";
import { loadPricingConfiguration } from "@/domain/pricing/repository";
import { hasSavedPricing } from "@/domain/onboarding/model";
import { getOnboardingProgress } from "@/domain/onboarding/repository";
import type { PricingConfigurationInput } from "@/domain/pricing/types";
import { requireMarinaMembership } from "@/lib/auth/session";
import { captureServerError } from "@/lib/monitoring/server";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import shellStyles from "../../overview.module.css";
import styles from "@/components/pricing/pricing-settings.module.css";
import setupStyles from "@/components/admin/overview/marina-setup.module.css";

export const metadata = { title: "Pricing configuration" };

const EMPTY_CONFIGURATION: PricingConfigurationInput = {
  currency: "EUR",
  model: "per_meter",
  taxBehavior: "exclusive",
  taxRateBps: 0,
  seasons: [{ name: "Base rate", startsOn: "", endsOn: "", meterRateMinor: 0, lengthRates: [] }],
  fees: [],
};

export default async function PricingSettingsPage() {
  const context = await requireMarinaMembership("/dashboard/settings/pricing");
  if (context.role !== "marina_admin") notFound();
  const supabase = await createClient();
  const [configuration, { data: paymentMethods, error: methodsError }, setup] = await Promise.all([
    loadPricingConfiguration(supabase, context.marinaId),
    supabase.from("marinas").select("accepts_online_payment, accepts_pay_at_marina, updated_at").eq("id", context.marinaId).single(),
    getOnboardingProgress(supabase, context.marinaId).catch((error: unknown) => {
      captureServerError(error, { operation: "marina_onboarding_pricing_read" });
      return undefined;
    }),
  ]);
  if (methodsError) throw new Error("Unable to load accepted payment methods.");
  const initialConfiguration: PricingConfigurationInput = configuration
    ? {
        currency: configuration.currency,
        model: configuration.model,
        taxBehavior: configuration.taxBehavior,
        taxRateBps: configuration.taxRateBps,
        seasons: configuration.seasons.map((season) => ({
          name: season.name,
          startsOn: season.startsOn,
          endsOn: season.endsOn,
          meterRateMinor: season.meterRateMinor,
          lengthRates: season.lengthRates,
        })),
        fees: configuration.fees,
      }
    : EMPTY_CONFIGURATION;
  const expectedUpdatedAt = configuration?.updatedAt ?? null;
  const pricingReady = hasSavedPricing(configuration);
  const action = updatePricingConfigurationAction.bind(null, expectedUpdatedAt);

  return (
    <AppShell activePage="settings" className={`${shellStyles.overview} ${styles.shell}`} context={context} description="Tenant-scoped berth rates, seasons, required fees, and VAT/tax behavior." title="Pricing" wide overviewHeader={<div className={styles.breadcrumb}><Link href="/dashboard/settings">Settings</Link><span>/</span><strong>Pricing</strong></div>}>
      <Link className={styles.back} href="/dashboard/settings">← Back to Settings</Link>
      <header className={styles.heading}><h1>Pricing</h1><p>Configure berth rates, seasonal pricing, mandatory fees, VAT, and billing currency.</p></header>
      {setup === undefined && (
        <p className={setupStyles.unavailable} role="alert">Marina setup status could not be loaded. Refresh to check or confirm your setup steps.</p>
      )}
      <PricingConfigurationForm
        action={action}
        configurationVersion={expectedUpdatedAt ?? "new"}
        initialConfiguration={initialConfiguration}
      />
      {setup !== undefined && <div className={setupStyles.confirmation}>
        {setup?.pricing_reviewed_at ? <p>Pricing review confirmed.</p> : <>
          <p>{pricingReady ? "Confirm the pricing currently saved for this marina." : "Save pricing with a rate for every season before confirming."}</p>
          <SetupActionForm action={confirmSetup.bind(null, "pricing", expectedUpdatedAt ?? "", initialConfiguration)}
            label="Confirm pricing reviewed" disabled={!pricingReady} />
        </>}
      </div>}
      <PaymentMethodsForm key={paymentMethods.updated_at} online={paymentMethods.accepts_online_payment} atMarina={paymentMethods.accepts_pay_at_marina} updatedAt={paymentMethods.updated_at} />
      {setup !== undefined && <div className={setupStyles.confirmation}>
        {setup?.payments_reviewed_at ? <p>Payment methods review confirmed.</p> : <>
          <p>Confirm the payment methods currently saved for this marina.</p>
          <SetupActionForm action={confirmSetup.bind(null, "payments", paymentMethods.updated_at, {
            online: paymentMethods.accepts_online_payment, atMarina: paymentMethods.accepts_pay_at_marina,
          })} label="Confirm payment methods reviewed" />
        </>}
      </div>}
    </AppShell>
  );
}
