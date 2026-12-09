"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { calendarDate, calendarDays, calendarKey, calendarMonth, isCalendarDate, shiftCalendarDay, shiftCalendarMonth } from "./calendar-model";
import styles from "./calendar.module.css";

const fullDate = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "min" | "max"> & {
  label: string;
  value?: string;
  defaultValue?: string;
  min?: string;
  max?: string;
  rangeStart?: string;
  rangeEnd?: string;
};

export function DateInput({ label, value, defaultValue = "", min = "", max = "", rangeStart, rangeEnd, ...props }: DateInputProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const selected = value ?? uncontrolledValue;
  const minDate = isCalendarDate(min) ? min : "0001-01-01";
  const maxDate = isCalendarDate(max) ? max : "9999-12-31";
  const base = isCalendarDate(selected) ? selected : min ? minDate : calendarKey(new Date());
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(calendarMonth(base));
  const [focused, setFocused] = useState(base);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const keyboardFocus = useRef(false);
  const days = calendarDays(month);
  useEffect(() => {
    if (!keyboardFocus.current || !open) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
    keyboardFocus.current = false;
  }, [focused, month, open]);
  useEffect(() => {
    if (value !== undefined) return;
    const form = input.current?.form;
    function reset() {
      setUncontrolledValue(defaultValue);
      setOpen(false);
    }
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [value, defaultValue]);
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.setCustomValidity(selected && (!isCalendarDate(selected) || selected < minDate || selected > maxDate)
      ? "Choose a valid date within the allowed range." : "");
  }, [selected, minDate, maxDate]);

  function clamp(date: string) {
    if (date.startsWith("+") || date > maxDate) return maxDate;
    if (date < minDate) return minDate;
    return date;
  }

  function changeOpen(next: boolean) {
    if (next) {
      if (props.readOnly || input.current?.matches(":disabled")) return;
      const initial = clamp(base);
      setMonth(calendarMonth(initial));
      setFocused(initial);
    }
    setOpen(next);
  }

  function focusDate(date: string) {
    const next = clamp(date);
    keyboardFocus.current = true;
    setFocused(next);
    setMonth(calendarMonth(next));
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const day = (calendarDate(date).getUTCDay() + 6) % 7;
    const next = event.key === "ArrowLeft" ? shiftCalendarDay(date, -1)
      : event.key === "ArrowRight" ? shiftCalendarDay(date, 1)
      : event.key === "ArrowUp" ? shiftCalendarDay(date, -7)
      : event.key === "ArrowDown" ? shiftCalendarDay(date, 7)
      : event.key === "Home" ? shiftCalendarDay(date, -day)
      : event.key === "End" ? shiftCalendarDay(date, 6 - day)
      : event.key === "PageUp" ? shiftCalendarMonth(date, event.shiftKey ? -12 : -1)
      : event.key === "PageDown" ? shiftCalendarMonth(date, event.shiftKey ? 12 : 1) : null;
    if (next) { event.preventDefault(); focusDate(next); }
  }
  function choose(date: string) {
    if (input.current) {
      // Dispatch through the existing form change handling so a changed date
      // invalidates the displayed quote exactly like manual date entry.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input.current, date);
      input.current.dispatchEvent(new Event("input", { bubbles: true }));
      input.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setUncontrolledValue(date);
    setOpen(false);
  }
  function navigateMonth(direction: number) {
    const next = calendarMonth(clamp(shiftCalendarMonth(month, direction)));
    setMonth(next);
    const first = clamp(next);
    setFocused(first);
  }
  return <Popover.Root open={open && !props.disabled} onOpenChange={changeOpen}>
      <div ref={anchor} className={styles.inputWrap}>
        <input {...props} ref={input} type="text" min={min || undefined} max={max || undefined} inputMode="none" placeholder={props.placeholder ?? "Select date"} pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" value={value} defaultValue={value === undefined ? defaultValue : undefined} onChange={event => {
          setUncontrolledValue(event.target.value);
          props.onChange?.(event);
        }} aria-label={props["aria-label"] ?? label} aria-haspopup="dialog"
          onClick={event => { props.onClick?.(event); if (!event.defaultPrevented) trigger.current?.click(); }}
          onKeyDown={event => {
            props.onKeyDown?.(event);
            if (!event.defaultPrevented && ["ArrowDown", "Enter", " "].includes(event.key)) {
              event.preventDefault();
              trigger.current?.click();
            }
          }} />
        <Popover.Trigger ref={trigger} disabled={props.disabled || props.readOnly} className={styles.trigger} aria-label={`Choose ${label.toLowerCase()}`}><CalendarDays size={18} aria-hidden="true" /></Popover.Trigger>
      </div>
      <Popover.Portal>
        <Popover.Positioner anchor={anchor} sideOffset={8} collisionPadding={12} align="start" className={styles.positioner}>
          <Popover.Popup className={styles.popup} initialFocus={() => grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')}>
            <div className={styles.navigation}>
              <button type="button" aria-label="Previous month" disabled={Boolean(minDate && month <= calendarMonth(minDate))} onClick={() => navigateMonth(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
              <Popover.Title className={styles.title} aria-live="polite"><span className="sr-only">{label} calendar: </span>{monthLabel.format(calendarDate(month))}</Popover.Title>
              <button type="button" aria-label="Next month" disabled={month >= calendarMonth(maxDate)} onClick={() => navigateMonth(1)}><ChevronRight size={19} aria-hidden="true" /></button>
            </div>
            <div ref={grid} role="grid" aria-label={`${label} calendar grid`} className={styles.grid}>
              <div role="row" className={styles.week}>
                {weekdays.map(day => <span role="columnheader" aria-label={day} key={day}>{day.slice(0, 2)}</span>)}
              </div>
              {Array.from({ length: 6 }, (_, row) => <div role="row" className={styles.week} key={row}>
                {days.slice(row * 7, row * 7 + 7).map(date => <div role="gridcell" aria-selected={date === selected} key={date}>
                  <button type="button" data-date={date} data-outside={date.slice(0, 7) !== month.slice(0, 7)} data-range={Boolean(rangeStart && rangeEnd && date > rangeStart && date < rangeEnd)} data-selected={date === selected || date === rangeStart || date === rangeEnd} disabled={!isCalendarDate(date) || Boolean(date < minDate || date > maxDate)} tabIndex={date === focused ? 0 : -1} aria-label={fullDate.format(calendarDate(date))} onKeyDown={event => onKeyDown(event, date)} onClick={() => choose(date)}>{calendarDate(date).getUTCDate()}</button>
                </div>)}
              </div>)}
            </div>
            <p className={styles.help}>Use arrow keys to move; Enter to select.</p>
            {!props.required && <button type="button" className={styles.close} onClick={() => choose("")}>Clear date</button>}
            <Popover.Close className={styles.close}>Close calendar</Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
  </Popover.Root>;
}
