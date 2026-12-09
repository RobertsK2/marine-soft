"use client";

import { useState } from "react";
import type { BookingSearchFieldErrors } from "@/domain/public-booking/types";
import { DateInput } from "@/components/date-picker/date-input";
import styles from "@/components/date-picker/calendar.module.css";

export function BookingDateFields({ arrivalDate, departureDate, minDate, errors }: {
  arrivalDate: string; departureDate: string; minDate: string; errors: BookingSearchFieldErrors;
}) {
  const [values, setValues] = useState({ arrivalDate, departureDate });
  return <>{([["arrivalDate", "Arrival date"], ["departureDate", "Departure date"]] as const).map(([name, label]) =>
    <div className="form-field" key={name}>
      <label htmlFor={`public-${name}`}>{label} <span aria-hidden="true" className={styles.required}>*</span></label>
      <DateInput id={`public-${name}`} name={name} label={label} defaultValue={values[name]} min={minDate} required
        rangeStart={values.arrivalDate} rangeEnd={values.departureDate}
        aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `public-${name}-error` : undefined}
        onChange={event => setValues(previous => ({ ...previous, [name]: event.target.value }))} />
      {errors[name] ? <p id={`public-${name}-error`} className="field-error">{errors[name]}</p> : null}
    </div>
  )}</>;
}
