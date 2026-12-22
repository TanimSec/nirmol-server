import { COLLECTED_STATUSES } from "../requests/request.constants.js";
import { RequestModel } from "../requests/request.model.js";
import {
  collectedItems,
  everyMonth,
  firstMonth,
  keyAs,
  rounded,
  roundedWeights,
  weights,
  type Scope,
  type Weights,
} from "./pipeline.js";

export async function wasteTotals(scope: Scope): Promise<Weights> {
  const [totals] = await RequestModel.aggregate<Weights>([
    ...collectedItems(scope),
    { $group: { _id: null, ...weights } },
    roundedWeights,
    { $unset: "_id" },
  ]);
  return totals ?? { collectedKg: 0, recyclableKg: 0, nonRecyclableKg: 0 };
}

/** Grouped by ID, so a renamed category stays one row. The newest name and colour are shown. */
export const wasteByCategory = (scope: Scope) =>
  RequestModel.aggregate<Weights & { id: string; name: string; streamColor: string }>([
    ...collectedItems(scope),
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: "$items.category",
        name: { $last: "$items.name" },
        streamColor: { $last: "$items.streamColor" },
        ...weights,
      },
    },
    roundedWeights,
    { $sort: { collectedKg: -1, name: 1 } },
    ...keyAs("id"),
  ]);

/** By the day the waste was collected, which is already a Dhaka calendar date. */
export async function monthlyCollection(scope: Scope) {
  const rows = await RequestModel.aggregate<{ month: string; pickups: number; collectedKg: number }>([
    {
      $match: {
        $and: [
          scope,
          { status: { $in: COLLECTED_STATUSES }, "collected.date": { $gte: `${firstMonth()}-01` } },
        ],
      },
    },
    {
      $group: {
        _id: { $substrCP: ["$collected.date", 0, 7] },
        pickups: { $sum: 1 },
        collectedKg: { $sum: { $sum: "$items.actualKg" } },
      },
    },
    rounded("collectedKg"),
    ...keyAs("month"),
  ]);
  return everyMonth(rows, { pickups: 0, collectedKg: 0 });
}
