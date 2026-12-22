import type { QueryFilter, UpdateQuery } from "mongoose";
import type { Role } from "../../config/roles.js";
import { conflict, notFound } from "../../lib/api-error.js";
import type { RequestStatus } from "./request.constants.js";
import { RequestModel, type RequestDoc } from "./request.model.js";

/** Every status change in the app. `to: null` keeps the current status. */
export const TRANSITIONS = {
  approve: { from: ["REQUESTED"], to: "APPROVED" },
  reject: { from: ["REQUESTED", "APPROVED", "SCHEDULED"], to: "REJECTED" },
  cancel: { from: ["REQUESTED", "APPROVED", "SCHEDULED"], to: "CANCELLED" },
  reassign: { from: ["APPROVED", "SCHEDULED"], to: null },
  schedule: { from: ["APPROVED", "SCHEDULED"], to: "SCHEDULED" },
  collect: { from: ["SCHEDULED"], to: "COLLECTED" },
  confirmFee: { from: ["COLLECTED"], to: "AWAITING_PAYMENT" },
  pay: { from: ["AWAITING_PAYMENT"], to: "PAID" },
  recycle: { from: ["PAID"], to: null },
  complete: { from: ["PAID"], to: "COMPLETED" },
} as const satisfies Record<string, { from: RequestStatus[]; to: RequestStatus | null }>;

export type Action = keyof typeof TRANSITIONS;

/** Limits a query to the requests one person may touch. */
export type Scope = QueryFilter<RequestDoc>;

const readable = (status: string) => status.toLowerCase().replace("_", " ");

export async function findRequest(id: string, scope: Scope) {
  const request = await RequestModel.findOne({ ...scope, _id: id });
  // The same answer whether it is missing or someone else's.
  if (!request) throw notFound("Request");
  return request;
}

/** Stops early with a clear message. The update itself checks again. */
export function assertAllowed(request: RequestDoc, action: Action) {
  const allowed: readonly RequestStatus[] = TRANSITIONS[action].from;
  if (!allowed.includes(request.status)) {
    throw conflict(`This is not possible while the request is ${readable(request.status)}.`);
  }
}

interface Change {
  id: string;
  scope: Scope;
  action: Action;
  byRole: Role | "SYSTEM";
  set?: UpdateQuery<RequestDoc>["$set"];
  note?: string;
  /** Extra conditions that must hold at the moment of the update. */
  only?: Scope;
}

/** One conditional update: if the status or owner changed in the meantime, nothing is written. */
export async function transition({ id, scope, action, byRole, set, note, only }: Change) {
  const { from, to } = TRANSITIONS[action];
  const before = await findRequest(id, scope);
  assertAllowed(before, action);

  const updated = await RequestModel.findOneAndUpdate(
    { $and: [{ _id: id, status: { $in: from } }, scope, only ?? {}] },
    {
      $set: { ...set, ...(to && { status: to }) },
      ...((to || note) && {
        $push: { statusHistory: { status: to ?? before.status, byRole, note } },
      }),
    },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) throw conflict("This request just changed. Refresh and try again.");
  return updated;
}
