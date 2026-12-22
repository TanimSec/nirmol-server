import type { PipelineStage, QueryFilter } from "mongoose";
import { lastMonths, startOfDay, TIME_ZONE } from "../../lib/dates.js";
import { COLLECTED_STATUSES } from "../requests/request.constants.js";
import type { RequestDoc } from "../requests/request.model.js";

/** Whose requests to count. {} means everyone's. Aggregation does not convert IDs, so pass ObjectIds. */
export type Scope = QueryFilter<RequestDoc>;

export interface Weights {
  collectedKg: number;
  recyclableKg: number;
  nonRecyclableKg: number;
}

/** One document per weighed waste item. */
export const collectedItems = (scope: Scope): PipelineStage[] => [
  { $match: { $and: [scope, { status: { $in: COLLECTED_STATUSES } }] } },
  { $unwind: "$items" },
];

/** Recyclable and non-recyclable weights exist only on processed items. $sum skips missing values. */
export const weights = {
  collectedKg: { $sum: "$items.actualKg" },
  recyclableKg: { $sum: "$items.recycling.recyclableKg" },
  nonRecyclableKg: { $sum: "$items.recycling.nonRecyclableKg" },
};

/** Sums of two-decimal numbers pick up float noise. This removes it. */
export const rounded = (...fields: string[]): PipelineStage => ({
  $set: Object.fromEntries(fields.map((field) => [field, { $round: [`$${field}`, 2] }])),
});

export const roundedWeights = rounded(...Object.keys(weights));

/** Renames the group key. */
export const keyAs = (name: string): PipelineStage[] => [
  { $set: { [name]: { $toString: "$_id" } } },
  { $unset: "_id" },
];

const MONTHS = 12;

export const firstMonth = () => lastMonths(MONTHS)[0] as string;
export const sinceFirstMonth = () => ({ $gte: startOfDay(`${firstMonth()}-01`) });

export const monthOf = (field: string) => ({
  $dateToString: { date: field, format: "%Y-%m", timezone: TIME_ZONE },
});

/** Adds the months that have no records, so charts show zero instead of skipping them. */
export function everyMonth<T extends { month: string }>(rows: T[], empty: Omit<T, "month">) {
  const found = new Map(rows.map((row) => [row.month, row]));
  return lastMonths(MONTHS).map((month) => found.get(month) ?? { ...empty, month });
}
