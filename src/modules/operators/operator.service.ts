import type { Types } from "mongoose";
import type { z } from "zod";
import { conflict, notFound } from "../../lib/api-error.js";
import { contains, findPage } from "../../lib/listing.js";
import { NotificationModel } from "../notifications/notification.model.js";
import { CLOSED_STATUSES } from "../requests/request.constants.js";
import { RequestModel } from "../requests/request.model.js";
import { deleteAccount, endSessions } from "../users/staff.service.js";
import { toPublicUser, UserModel } from "../users/user.model.js";
import type { listOperatorsSchema, updateOperatorSchema } from "./operator.schema.js";

const NO_WORK = { totalRequests: 0, openRequests: 0 };

/** How many requests each operator has, and how many still need work. */
async function workOf(ids: Types.ObjectId[]) {
  const rows = await RequestModel.aggregate<{ _id: Types.ObjectId } & typeof NO_WORK>([
    { $match: { "operator.id": { $in: ids } } },
    {
      $group: {
        _id: "$operator.id",
        totalRequests: { $sum: 1 },
        openRequests: { $sum: { $cond: [{ $in: ["$status", CLOSED_STATUSES] }, 0, 1] } },
      },
    },
  ]);
  const byId = new Map(rows.map(({ _id, ...work }) => [String(_id), work]));
  return (id: Types.ObjectId) => byId.get(String(id)) ?? NO_WORK;
}

export async function findOperator(id: string) {
  // The role is part of the query, so these actions can never reach a customer or an admin.
  const operator = await UserModel.findOne({ _id: id, role: "OPERATOR" });
  if (!operator) throw notFound("Operator");
  return operator;
}

export async function listOperators({ q, status, ...page }: z.infer<typeof listOperatorsSchema>) {
  const filter = {
    role: "OPERATOR",
    ...(status && { status }),
    ...(q && { $or: ["name", "email", "phone"].map((field) => ({ [field]: contains(q) })) }),
  };
  const { items, meta } = await findPage(UserModel, filter, page);
  const work = await workOf(items.map((operator) => operator._id));
  return {
    items: items.map((operator) => ({ ...toPublicUser(operator), ...work(operator._id) })),
    meta,
  };
}

/** A deactivated operator is signed out everywhere. Open requests stay and are counted in the reply. */
export async function updateOperator(id: string, input: z.infer<typeof updateOperatorSchema>) {
  const operator = await findOperator(id);
  operator.set(input);
  await operator.save();
  if (operator.status === "INACTIVE") await endSessions(operator._id);
  const work = await workOf([operator._id]);
  return { ...toPublicUser(operator), ...work(operator._id) };
}

export async function deleteOperator(id: string) {
  const operator = await findOperator(id);
  if (await RequestModel.exists({ "operator.id": operator._id })) {
    throw conflict("This operator has collection records. Deactivate the account instead.");
  }
  await deleteAccount(id);
  await NotificationModel.deleteMany({ userId: operator._id });
}
