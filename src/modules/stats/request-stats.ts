import { REQUEST_STATUSES, type RequestStatus } from "../requests/request.constants.js";
import { RequestModel } from "../requests/request.model.js";
import { everyMonth, keyAs, monthOf, sinceFirstMonth, type Scope } from "./pipeline.js";

/** Every status is present, with 0 when there are none. */
export async function statusCounts(scope: Scope) {
  const rows = await RequestModel.aggregate<{ _id: RequestStatus; count: number }>([
    { $match: scope },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const found = new Map(rows.map((row) => [row._id, row.count]));
  return Object.fromEntries(
    REQUEST_STATUSES.map((status) => [status, found.get(status) ?? 0]),
  ) as Record<RequestStatus, number>;
}

export const sumCounts = (counts: Record<string, number>) =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

export async function monthlyRequests(scope: Scope) {
  const rows = await RequestModel.aggregate<{ month: string; requests: number }>([
    { $match: { $and: [scope, { createdAt: sinceFirstMonth() }] } },
    { $group: { _id: monthOf("$createdAt"), requests: { $sum: 1 } } },
    ...keyAs("month"),
  ]);
  return everyMonth(rows, { requests: 0 });
}
