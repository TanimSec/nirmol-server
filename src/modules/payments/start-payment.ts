import { randomBytes } from "node:crypto";
import mongoose, { type Types } from "mongoose";
import { conflict } from "../../lib/api-error.js";
import { RequestModel } from "../requests/request.model.js";
import { assertAllowed, findRequest } from "../requests/transition.js";
import { PaymentModel } from "./payment.model.js";
import { closePayment } from "./settle.js";
import { createSession } from "./sslcommerz.js";

const SESSION_MINUTES = 30;

const underReview = () => conflict("Your last payment is being reviewed. Please do not pay again.");
const alreadyStarting = () => conflict("A payment is already starting. Try again in a moment.");

/** Returns the address of the gateway's payment page. The amount always comes from the database. */
export async function startPayment(requestId: string, customerId: Types.ObjectId) {
  const request = await findRequest(requestId, { "customer.id": customerId });
  assertAllowed(request, "pay");
  if (!request.finalFee) throw conflict("The final fee is not ready yet.");

  if (await PaymentModel.exists({ requestId: request._id, onHold: true })) throw underReview();

  const open = await PaymentModel.findOne({ requestId: request._id, status: "PENDING" });
  if (open) {
    const minutes = (Date.now() - open.createdAt.getTime()) / 60_000;
    if (open.gatewayUrl && minutes < SESSION_MINUTES) return open.gatewayUrl;
    // No page yet: another click is still waiting for the gateway.
    if (!open.gatewayUrl && minutes < 1) throw alreadyStarting();
    const closed = await closePayment(open.tranId, "EXPIRED");
    if (closed?.status === "PAID") throw conflict("This request is already paid.");
    if (closed?.onHold) throw underReview();
  }

  const payment = await PaymentModel.create({
    tranId: `${request.requestNumber}-${randomBytes(4).toString("hex")}`,
    requestId: request._id,
    requestNumber: request.requestNumber,
    customerId,
    amount: request.finalFee,
  }).catch((error: unknown) => {
    // A double click: the other click holds the only open payment.
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      throw alreadyStarting();
    }
    throw error;
  });

  try {
    const gatewayUrl = await createSession(payment, request);
    await PaymentModel.updateOne({ _id: payment._id }, { gatewayUrl });
    await RequestModel.updateOne(
      { _id: request._id, status: "AWAITING_PAYMENT" },
      { paymentStatus: "PENDING" },
    );
    return gatewayUrl;
  } catch (error) {
    await PaymentModel.updateOne(
      { _id: payment._id, status: "PENDING" },
      { status: "FAILED", failureReason: "GATEWAY_ERROR" },
    );
    throw error;
  }
}
