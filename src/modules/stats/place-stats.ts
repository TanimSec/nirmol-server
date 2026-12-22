import { RequestModel } from "../requests/request.model.js";
import {
  collectedItems,
  keyAs,
  rounded,
  roundedWeights,
  weights,
  type Weights,
} from "./pipeline.js";

interface AreaTotals {
  id: string;
  name: string;
  city: string;
  requests: number;
  completed: number;
  collectedKg: number;
  revenue: number;
}

export const areaTotals = () =>
  RequestModel.aggregate<AreaTotals>([
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: "$pickup.area.id",
        name: { $last: "$pickup.area.name" },
        city: { $last: "$pickup.area.city" },
        requests: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
        collectedKg: { $sum: { $sum: "$items.actualKg" } },
        revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "PAID"] }, "$finalFee", 0] } },
      },
    },
    rounded("collectedKg", "revenue"),
    { $sort: { collectedKg: -1, requests: -1, name: 1 } },
    ...keyAs("id"),
  ]);

interface CenterPerformance extends Weights {
  id: string;
  name: string;
  batches: number;
  /** Percentage of the received weight that could be recycled. */
  recoveryRate: number;
}

export const centerPerformance = () =>
  RequestModel.aggregate<CenterPerformance>([
    ...collectedItems({}),
    { $match: { "items.recycling.center.id": { $exists: true } } },
    { $sort: { "items.recycling.processedAt": 1 } },
    {
      $group: {
        _id: "$items.recycling.center.id",
        name: { $last: "$items.recycling.center.name" },
        batches: { $sum: 1 },
        ...weights,
      },
    },
    roundedWeights,
    {
      $set: {
        recoveryRate: {
          $cond: [
            { $gt: ["$collectedKg", 0] },
            { $round: [{ $multiply: [{ $divide: ["$recyclableKg", "$collectedKg"] }, 100] }, 1] },
            0,
          ],
        },
      },
    },
    { $sort: { collectedKg: -1, name: 1 } },
    ...keyAs("id"),
  ]);
