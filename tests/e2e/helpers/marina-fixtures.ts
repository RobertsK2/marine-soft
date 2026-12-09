import { createClient } from "@supabase/supabase-js";
import { shiftCalendarDay } from "../../../src/components/date-picker/calendar-model";

export const PILOT_MARINA_ID = "d1000000-0000-4000-8000-000000000001";

export function localMarinaDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
    throw new Error("Local Supabase and its server key are required for marina fixtures.");
  }
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function futureMarinaStay(daysAhead: number, nights: number) {
  // The CI runner shares a calendar anchor with the local pricing seed.
  const today = process.env.E2E_MARINA_TODAY ?? new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Riga",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format();
  const arrivalDate = shiftCalendarDay(today, daysAhead);
  return { arrivalDate, departureDate: shiftCalendarDay(arrivalDate, nights) };
}
