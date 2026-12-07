"use client";

import { DateInput } from "@/components/date-picker/date-input";

import { CircleAlert, LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useDirtyNavigation } from "@/components/dashboard-navigation";
import { PaymentMethods } from "./payment-methods-form";
import { savePricingSettings } from "@/app/dashboard/settings/pricing/actions";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type {
  PricingConfigurationActionState,
  MandatoryFee,
  PricingConfigurationInput,
  PricingModel,
} from "@/domain/pricing/types";

const initialState: PricingConfigurationActionState = { status: "idle" };
const subscribeToHydration = () => () => {};

const newSeason = (model: PricingModel) => ({
  name: "",
  startsOn: "",
  endsOn: "",
  meterRateMinor: model === "per_meter" ? 0 : null,
  lengthRates: model === "length_interval" ? [{ minLengthM: 0, maxLengthM: 20, nightlyRateMinor: 0 }] : [],
});

const newFee = (): MandatoryFee => ({
  name: "",
  type: "per_booking",
  amountMinor: 0,
  percentageBps: null,
});

function numericInput(value: number) {
  return Number.isFinite(value) ? value : "";
}

function PricingRow({ children, initiallyOpen }: { children: ReactNode; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details className="pricing-editor" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>{children}</details>;
}

export function PricingConfigurationForm(props: {
  initialConfiguration: PricingConfigurationInput;
  pricingVersion: string | null;
  methodsVersion: string;
  online: boolean;
  atMarina: boolean;
}) {
  const [baseline, setBaseline] = useState(props);
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [configuration, setConfiguration] = useState(props.initialConfiguration);
  const [online, setOnline] = useState(props.online);
  const [atMarina, setAtMarina] = useState(props.atMarina);
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const [state, setState] = useState<PricingConfigurationActionState>(initialState);
  const activeVersion = baseline.methodsVersion;
  const serialized = useMemo(() => JSON.stringify(configuration), [configuration]);

  const dirty = serialized !== JSON.stringify(baseline.initialConfiguration)
    || online !== baseline.online || atMarina !== baseline.atMarina;
  useEffect(() => {
    if (state.status !== "success") return;
    const timeout = window.setTimeout(() => setState(initialState), 4000);
    return () => window.clearTimeout(timeout);
  }, [state]);
  const discard = useCallback(() => {
    setConfiguration(baseline.initialConfiguration);
    setOnline(baseline.online);
    setAtMarina(baseline.atMarina);
    setState(initialState);
  }, [baseline]);
  useDirtyNavigation(dirty, discard, pending);
  async function save(form: FormData) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    try {
      const result = await savePricingSettings(baseline.pricingVersion, baseline.methodsVersion, baseline.initialConfiguration, form);
      if (result.status === "error") { setState(result); return; }
      setConfiguration(result.configuration);
      setBaseline({ initialConfiguration: result.configuration, pricingVersion: result.pricingVersion,
        methodsVersion: result.methodsVersion, online, atMarina });
      setState({ status: "success", message: "Changes saved" });
    } catch {
      setState({ status: "error", message: "Save failed. Check your connection and try again." });
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  function setModel(model: PricingModel) {
    setConfiguration((current) => ({
      ...current,
      model,
      seasons: current.seasons.map((season) => ({
        ...season,
        meterRateMinor: model === "per_meter" ? (season.meterRateMinor ?? 0) : null,
        lengthRates: model === "length_interval"
          ? (season.lengthRates.length ? season.lengthRates : [{ minLengthM: 0, maxLengthM: 20, nightlyRateMinor: 0 }])
          : [],
      })),
    }));
  }

  return (
    <form method="post" className="pricing-config-form" noValidate onSubmit={event => {
      event.preventDefault();
      void save(new FormData(event.currentTarget));
    }}>
      <fieldset className="pricing-fields" disabled={!hydrated || pending}>
        <input name="configuration" type="hidden" value={serialized} />

        <section className="form-section" aria-labelledby="pricing-base-heading">
          <div className="form-section-heading">
            <div>
              <h2 id="pricing-base-heading">Seasonal pricing and berth rates</h2>
              <p>Choose how berth rates are calculated. Set rates for each period below.</p>
            </div>
          </div>
          <div className="berth-form-grid berth-form-grid-two">
            <div className="form-field">
              <label htmlFor="pricing-currency">Currency</label>
              <input id="pricing-currency" maxLength={3} required value={configuration.currency} onChange={(event) => setConfiguration({ ...configuration, currency: event.target.value.toUpperCase() })} />
              {state.fieldErrors?.currency ? <p className="field-error">{state.fieldErrors.currency}</p> : null}
            </div>
            <div className="form-field">
              <label htmlFor="pricing-model">Pricing model</label>
              <select id="pricing-model" value={configuration.model} onChange={(event) => setModel(event.target.value as PricingModel)}>
                <option value="per_meter">Per meter / night</option>
                <option value="length_interval">Fixed by vessel-length interval / night</option>
              </select>
              {state.fieldErrors?.model ? <p className="field-error">{state.fieldErrors.model}</p> : null}
            </div>
          </div>

          <div className="pricing-subsection" aria-labelledby="pricing-seasons-heading">
            <div className="form-section-heading">
              <div>
                <h3 id="pricing-seasons-heading">Seasonal rates</h3>
                <p>Configure rates by period. End dates are exclusive; periods cannot overlap.</p>
              </div>
            </div>
            <div className="pricing-config-list">
              {configuration.seasons.map((season, seasonIndex) => (
                <PricingRow key={`${activeVersion}-${seasonIndex}-${state.status}`} initiallyOpen={!season.name || !!state.fieldErrors?.seasons}>
                  <summary className="pricing-row-summary">
                    <span><strong>{season.name || "New season"}</strong><small>{season.startsOn || "Start date"} – {season.endsOn || "End date"} (exclusive)</small></span>
                    <span className="pricing-row-rate">{configuration.model === "per_meter" ? `${configuration.currency} ${((season.meterRateMinor ?? 0) / 100).toFixed(2)} / metre / night` : `${season.lengthRates.length} length ${season.lengthRates.length === 1 ? "interval" : "intervals"}`}</span>
                    <span className="pricing-edit-label"><Pencil size={15} aria-hidden="true" /><span className="sr-only">Edit season {seasonIndex + 1}</span></span>
                  </summary>
                <fieldset className="pricing-config-card">
                  <legend>Edit season {seasonIndex + 1}</legend>
                  <div className="berth-form-grid berth-form-grid-three">
                    <div className="form-field"><label htmlFor={`season-${seasonIndex}-name`}>Name</label><input id={`season-${seasonIndex}-name`} maxLength={80} required value={season.name} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, name: event.target.value } : item) }))} /></div>
                    <div className="form-field"><label htmlFor={`season-${seasonIndex}-starts`}>Starts on</label><DateInput id={`season-${seasonIndex}-starts`} required label="Starts on" value={season.startsOn} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, startsOn: event.target.value } : item) }))} /></div>
                    <div className="form-field"><label htmlFor={`season-${seasonIndex}-ends`}>Ends on (exclusive)</label><DateInput id={`season-${seasonIndex}-ends`} required label="Ends on (exclusive)" value={season.endsOn} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, endsOn: event.target.value } : item) }))} /></div>
                  </div>
                  {configuration.model === "per_meter" ? (
                    <div className="form-field pricing-rate-field"><label htmlFor={`season-${seasonIndex}-meter-rate`}>Nightly rate per meter / minor units</label><input id={`season-${seasonIndex}-meter-rate`} min={0} step={1} type="number" value={numericInput(season.meterRateMinor ?? 0)} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, meterRateMinor: event.target.valueAsNumber } : item) }))} /></div>
                  ) : (
                    <div className="pricing-length-rates">
                      {season.lengthRates.map((rate, rateIndex) => (
                        <div className="pricing-length-row" key={rateIndex}>
                          <div className="form-field"><label htmlFor={`season-${seasonIndex}-rate-${rateIndex}-min`}>Min length (m)</label><input id={`season-${seasonIndex}-rate-${rateIndex}-min`} min={0} step="0.01" type="number" value={numericInput(rate.minLengthM)} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, lengthRates: item.lengthRates.map((entry, entryIndex) => entryIndex === rateIndex ? { ...entry, minLengthM: event.target.valueAsNumber } : entry) } : item) }))} /></div>
                          <div className="form-field"><label htmlFor={`season-${seasonIndex}-rate-${rateIndex}-max`}>Max length (m, exclusive)</label><input id={`season-${seasonIndex}-rate-${rateIndex}-max`} min={0.01} step="0.01" type="number" value={numericInput(rate.maxLengthM)} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, lengthRates: item.lengthRates.map((entry, entryIndex) => entryIndex === rateIndex ? { ...entry, maxLengthM: event.target.valueAsNumber } : entry) } : item) }))} /></div>
                          <div className="form-field"><label htmlFor={`season-${seasonIndex}-rate-${rateIndex}-price`}>Nightly price / minor units</label><input id={`season-${seasonIndex}-rate-${rateIndex}-price`} min={0} step={1} type="number" value={numericInput(rate.nightlyRateMinor)} onChange={(event) => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, lengthRates: item.lengthRates.map((entry, entryIndex) => entryIndex === rateIndex ? { ...entry, nightlyRateMinor: event.target.valueAsNumber } : entry) } : item) }))} /></div>
                          <button aria-label={`Remove length rate ${rateIndex + 1} from season ${seasonIndex + 1}`} className="button button-quiet pricing-remove" disabled={season.lengthRates.length === 1} type="button" onClick={() => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, lengthRates: item.lengthRates.filter((_, entryIndex) => entryIndex !== rateIndex) } : item) }))}><Trash2 size={15} aria-hidden="true" /> Remove</button>
                        </div>
                      ))}
                      <button className="button button-secondary" type="button" onClick={() => setConfiguration((current) => ({ ...current, seasons: current.seasons.map((item, index) => index === seasonIndex ? { ...item, lengthRates: [...item.lengthRates, { minLengthM: item.lengthRates.at(-1)?.maxLengthM ?? 0, maxLengthM: (item.lengthRates.at(-1)?.maxLengthM ?? 0) + 10, nightlyRateMinor: 0 }] } : item) }))}><Plus size={15} aria-hidden="true" /> Add length interval</button>
                    </div>
                  )}
                  <button className="button button-quiet pricing-remove" disabled={configuration.seasons.length === 1} type="button" onClick={() => setConfiguration((current) => ({ ...current, seasons: current.seasons.filter((_, index) => index !== seasonIndex) }))}><Trash2 size={15} aria-hidden="true" /> Remove season</button>
                </fieldset>
                </PricingRow>
              ))}
            </div>
            {state.fieldErrors?.seasons ? <p className="field-error pricing-config-error">{state.fieldErrors.seasons}</p> : null}
            <button className="button button-secondary pricing-add" type="button" onClick={() => setConfiguration((current) => ({ ...current, seasons: [...current.seasons, newSeason(current.model)] }))}><Plus size={15} aria-hidden="true" /> Add season</button>
          </div>
        </section>

        <section className="form-section" aria-labelledby="pricing-tax-heading">
          <div className="form-section-heading"><div><h2 id="pricing-tax-heading">VAT and required fees</h2><p>Choose how VAT is included in booking prices.</p></div></div>
          <div className="berth-form-grid berth-form-grid-two">
            <div className="form-field"><label htmlFor="pricing-tax-behavior">VAT / tax mode</label><select id="pricing-tax-behavior" value={configuration.taxBehavior} onChange={(event) => setConfiguration({ ...configuration, taxBehavior: event.target.value as PricingConfigurationInput["taxBehavior"] })}><option value="exclusive">Exclusive — added to prices</option><option value="inclusive">Inclusive — included in prices</option></select>{state.fieldErrors?.taxBehavior ? <p className="field-error">{state.fieldErrors.taxBehavior}</p> : null}</div>
            <div className="form-field"><label htmlFor="pricing-tax-rate">VAT percentage (%)</label><input id="pricing-tax-rate" inputMode="decimal" min={0} max={100} step="0.01" type="number" value={numericInput(configuration.taxRateBps / 100)} onChange={(event) => setConfiguration({ ...configuration, taxRateBps: Math.round(event.target.valueAsNumber * 100) })} /><p className="field-help">Use 0% when no VAT applies.</p>{state.fieldErrors?.taxRateBps ? <p className="field-error">{state.fieldErrors.taxRateBps}</p> : null}</div>
          </div>

          <div className="pricing-subsection" aria-labelledby="pricing-fees-heading">
            <div className="form-section-heading">
              <div><h3 id="pricing-fees-heading">Required fees</h3><p>All listed fees apply automatically to booking quotes.</p></div>
            </div>
            <div className="pricing-config-list">
              {configuration.fees.map((fee, feeIndex) => (
                <PricingRow key={`${activeVersion}-${feeIndex}-${state.status}`} initiallyOpen={!fee.name || !!state.fieldErrors?.fees}>
                  <summary className="pricing-row-summary">
                    <span><strong>{fee.name || "New fee"}</strong><small>{fee.type === "percentage" ? `${(fee.percentageBps ?? 0) / 100}% of accommodation` : `${configuration.currency} ${((fee.amountMinor ?? 0) / 100).toFixed(2)} / ${fee.type.replace("per_", "")}`}</small></span>
                    <span className="pricing-edit-label"><Pencil size={15} aria-hidden="true" /><span className="sr-only">Edit fee {feeIndex + 1}</span></span>
                  </summary>
                <div className="pricing-fee-row">
                  <div className="form-field"><label htmlFor={`fee-${feeIndex}-name`}>Fee name</label><input id={`fee-${feeIndex}-name`} maxLength={80} required value={fee.name} onChange={(event) => setConfiguration((current) => ({ ...current, fees: current.fees.map((item, index) => index === feeIndex ? { ...item, name: event.target.value } : item) }))} /></div>
                  <div className="form-field"><label htmlFor={`fee-${feeIndex}-type`}>Fee type</label><select id={`fee-${feeIndex}-type`} value={fee.type} onChange={(event) => setConfiguration((current) => ({ ...current, fees: current.fees.map((item, index) => index === feeIndex ? { ...item, type: event.target.value as MandatoryFee["type"], amountMinor: event.target.value === "percentage" ? null : (item.amountMinor ?? 0), percentageBps: event.target.value === "percentage" ? (item.percentageBps ?? 1) : null } : item) }))}><option value="per_booking">Per booking</option><option value="per_night">Per night</option><option value="per_vessel">Per vessel</option><option value="percentage">Percentage of accommodation</option></select></div>
                  <div className="form-field"><label htmlFor={`fee-${feeIndex}-value`}>{fee.type === "percentage" ? "Basis points" : "Amount / minor units"}</label><input id={`fee-${feeIndex}-value`} min={fee.type === "percentage" ? 1 : 0} max={fee.type === "percentage" ? 10000 : undefined} step={1} type="number" value={numericInput(fee.type === "percentage" ? (fee.percentageBps ?? 1) : (fee.amountMinor ?? 0))} onChange={(event) => setConfiguration((current) => ({ ...current, fees: current.fees.map((item, index) => index === feeIndex ? item.type === "percentage" ? { ...item, percentageBps: event.target.valueAsNumber } : { ...item, amountMinor: event.target.valueAsNumber } : item) }))} /></div>
                  <button aria-label={`Remove mandatory fee ${feeIndex + 1}`} className="button button-quiet pricing-remove" type="button" onClick={() => setConfiguration((current) => ({ ...current, fees: current.fees.filter((_, index) => index !== feeIndex) }))}><Trash2 size={15} aria-hidden="true" /> Remove</button>
                </div>
                </PricingRow>
              ))}
              {configuration.fees.length === 0 ? <p className="map-readonly-note">No mandatory fees configured.</p> : null}
            </div>
            {state.fieldErrors?.fees ? <p className="field-error pricing-config-error">{state.fieldErrors.fees}</p> : null}
            <button className="button button-secondary pricing-add" type="button" onClick={() => setConfiguration((current) => ({ ...current, fees: [...current.fees, newFee()] }))}><Plus size={15} aria-hidden="true" /> Add Fee</button>
          </div>
        </section>

        <PaymentMethods online={online} atMarina={atMarina} setOnline={setOnline} setAtMarina={setAtMarina} />
      </fieldset>
      {state.fieldErrors?.configuration ? <p className="form-message form-error" role="alert">{state.fieldErrors.configuration}</p> : null}
      {state.message && (state.status !== "success" || !dirty) ? <p className={state.status === "success" ? "pricing-save-success" : "form-message form-error"} role={state.status === "success" ? "status" : "alert"}>{state.message}</p> : null}
      <p className="pricing-snapshot-note">Pricing changes apply to new booking quotes. Existing booking price snapshots remain unchanged.</p>
      {(dirty || pending) && <div className="form-actions pricing-save-bar">
        <span className="pricing-unsaved-label"><CircleAlert size={16} aria-hidden="true" />Unsaved changes</span>
        <div className="pricing-save-buttons">
          <button className="button button-quiet" type="button" disabled={pending} onClick={discard}>Discard</button>
          <button className="button button-primary" type="submit" disabled={!hydrated || pending}>
            {pending && <LoaderCircle size={16} aria-hidden="true" />}{pending ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>}
    </form>
  );
}
