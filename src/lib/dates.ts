import { z } from "zod";

export const TIME_ZONE = "Asia/Dhaka";

export const TIME_SLOTS = ["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00"] as const;

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });

/** Calendar days are plain YYYY-MM-DD text in Dhaka time, so they compare as strings. */
export const dayInDhaka = (date = new Date()) => dayFormat.format(date);

export const today = () => dayInDhaka();

export function daysFromToday(days: number) {
  const date = new Date(`${today()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The last months as YYYY-MM, oldest first, ending with the current one. */
export function lastMonths(count: number) {
  const [year, month] = today().split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(year, month - count + index, 1)).toISOString().slice(0, 7),
  );
}

export const startOfDay = (day: string) => new Date(`${day}T00:00:00+06:00`);
export const endOfDay = (day: string) => new Date(`${day}T23:59:59.999+06:00`);

export const daySchema = z.iso.date("Enter a valid date");
export const timeSlotSchema = z.enum(TIME_SLOTS, "Choose a time slot");
