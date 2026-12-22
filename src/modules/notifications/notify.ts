import type { ClientSession, Types } from "mongoose";
import type { RequestDoc } from "../requests/request.model.js";
import { UserModel } from "../users/user.model.js";
import { NotificationModel } from "./notification.model.js";

type Recipient = "CUSTOMER" | "OPERATOR" | "ADMINS";

const activeAdmins = async () =>
  (await UserModel.find({ role: "ADMIN", status: "ACTIVE" }, "_id")).map((admin) => admin._id);

async function idsFor(recipients: Recipient[], request: RequestDoc) {
  const ids: Types.ObjectId[] = [];
  if (recipients.includes("CUSTOMER")) ids.push(request.customer.id);
  if (recipients.includes("OPERATOR") && request.operator) ids.push(request.operator.id);
  if (recipients.includes("ADMINS")) ids.push(...(await activeAdmins()));
  return ids;
}

/**
 * Runs after the change is saved. A failure is logged and not thrown, because the
 * change itself succeeded and reporting an error would invite a second attempt.
 */
export async function notify(
  request: RequestDoc,
  recipients: Recipient[],
  title: string,
  message: string,
) {
  try {
    const ids = await idsFor(recipients, request);
    await NotificationModel.insertMany(
      ids.map((userId) => ({ userId, title, message, requestId: request._id })),
    );
  } catch (error) {
    console.error(`Could not notify about ${request.requestNumber}`, error);
  }
}

/** Saved in the caller's transaction, so a failure here also undoes the change it reports. */
export async function alertAdmins(
  { requestId }: { requestId: Types.ObjectId },
  title: string,
  message: string,
  session: ClientSession,
) {
  const ids = await activeAdmins();
  await NotificationModel.insertMany(
    ids.map((userId) => ({ userId, title, message, requestId })),
    { session },
  );
}
