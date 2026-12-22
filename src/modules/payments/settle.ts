import mongoose, { type QueryFilter, type UpdateQuery } from "mongoose";
import { conflict, notFound } from "../../lib/api-error.js";
import { sameAmount } from "../../lib/money.js";
import { alertAdmins, notify } from "../notifications/notify.js";
import { RequestModel } from "../requests/request.model.js";
import { TRANSITIONS } from "../requests/transition.js";
import { PaymentModel, type PaymentDoc } from "./payment.model.js";
import { findValidationId, isValid, validatePayment, type Validation } from "./sslcommerz.js";

function matches(payment: PaymentDoc, proof: Validation) {
  return (
    isValid(proof.status) &&
    proof.tran_id === payment.tranId &&
    proof.currency_type === payment.currency &&
    sameAmount(proof.currency_amount ?? proof.amount ?? 0, payment.amount)
  );
}

class AlreadyPaid extends Error {}

/** Marks payment and request together. Either both change or neither does. */
async function markPaid(payment: PaymentDoc, proof: Validation) {
  return mongoose.connection.transaction(async (session) => {
    const paid = await PaymentModel.findOneAndUpdate(
      { _id: payment._id, status: { $ne: "PAID" } },
      {
        $set: {
          status: "PAID",
          onHold: false,
          method: proof.card_type,
          valId: proof.val_id,
          bankTranId: proof.bank_tran_id,
          paidAt: new Date(),
        },
        $unset: { failureReason: "", gatewayUrl: "" },
      },
      { session, returnDocument: "after" },
    );
    if (!paid) return null;

    const request = await RequestModel.findOneAndUpdate(
      { _id: payment.requestId, status: { $in: TRANSITIONS.pay.from } },
      {
        $set: { status: TRANSITIONS.pay.to, paymentStatus: "PAID" },
        $push: { statusHistory: { status: TRANSITIONS.pay.to, byRole: "SYSTEM" } },
      },
      { session, returnDocument: "after" },
    );
    if (!request) throw new AlreadyPaid();

    // The customer finished an older attempt while a newer one was open.
    await PaymentModel.updateMany(
      { requestId: payment.requestId, status: "PENDING" },
      { $set: { status: "FAILED", failureReason: "EXPIRED" }, $unset: { gatewayUrl: "" } },
      { session },
    );
    return request;
  });
}

const isDuplicateKey = (error: unknown) =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

interface Flag {
  only: QueryFilter<PaymentDoc>;
  set: UpdateQuery<PaymentDoc>["$set"];
  title: string;
  message: (requestNumber: string) => string;
}

/** Saves the mark and the admin's alert together, so money is never set aside without anyone knowing. */
const flag = (payment: PaymentDoc, { only, set, title, message }: Flag) =>
  mongoose.connection.transaction(async (session) => {
    const marked = await PaymentModel.findOneAndUpdate(
      { $and: [{ _id: payment._id }, only] },
      { $set: set },
      { session },
    );
    if (marked) await alertAdmins(marked, title, message(marked.requestNumber), session);
  });

const markDuplicate = (payment: PaymentDoc, proof: Validation) =>
  flag(payment, {
    only: { status: { $ne: "PAID" }, failureReason: { $ne: "DUPLICATE" } },
    set: {
      status: "FAILED",
      failureReason: "DUPLICATE",
      onHold: false,
      method: proof.card_type,
      bankTranId: proof.bank_tran_id,
    },
    title: "Refund needed",
    message: (number) => `${number} was paid twice. Refund transaction ${payment.tranId} in SSLCommerz.`,
  });

/** Also reaches attempts that were already closed, because the money has arrived all the same. */
const hold = (payment: PaymentDoc) =>
  flag(payment, {
    only: { status: { $ne: "PAID" }, onHold: false },
    set: { onHold: true },
    title: "Payment on hold",
    message: (number) => `SSLCommerz marked the payment for ${number} as risky. Review ${payment.tranId} there.`,
  });

/** An admin has dealt with these, so a repeated notice from the gateway changes nothing. */
const isFinal = ({ status, failureReason }: PaymentDoc) =>
  status === "PAID" || failureReason === "DUPLICATE" || failureReason === "REJECTED";

/**
 * The only way a payment becomes PAID. The success page, the gateway's own notice and the
 * status check all end here, in any order and any number of times.
 */
export async function settlePayment(tranId: string, valId?: string) {
  const payment = await PaymentModel.findOne({ tranId });
  if (!payment || isFinal(payment)) return payment;

  const id = valId ?? (await findValidationId(tranId));
  if (!id) return payment;
  const proof = await validatePayment(id);
  if (!matches(payment, proof)) return payment;

  if (proof.risk_level === "1") {
    await hold(payment);
    return PaymentModel.findById(payment._id);
  }

  try {
    const request = await markPaid(payment, proof);
    if (request) {
      await notify(
        request,
        ["CUSTOMER", "OPERATOR", "ADMINS"],
        "Payment completed",
        `৳${payment.amount} was paid for ${request.requestNumber}.`,
      );
    }
  } catch (error) {
    if (!(error instanceof AlreadyPaid) && !isDuplicateKey(error)) throw error;
    await markDuplicate(payment, proof);
  }
  return PaymentModel.findById(payment._id);
}

/** Closes an attempt that did not work, after asking the gateway whether it did after all. */
export async function closePayment(tranId: string, reason: "FAILED" | "CANCELLED" | "EXPIRED") {
  const payment = await settlePayment(tranId).catch(async (error: unknown) => {
    // The attempt stays open, but its finished gateway page must not be offered again.
    await PaymentModel.updateOne({ tranId, status: "PENDING" }, { $unset: { gatewayUrl: "" } });
    throw error;
  });
  if (payment?.status !== "PENDING" || payment.onHold) return payment;

  const closed = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, status: "PENDING", onHold: false },
    { $set: { status: "FAILED", failureReason: reason }, $unset: { gatewayUrl: "" } },
    { returnDocument: "after" },
  );
  if (closed) await showOnRequest(closed, reason === "FAILED" ? "FAILED" : "UNPAID");
  return closed ?? PaymentModel.findById(payment._id);
}

const showOnRequest = (payment: PaymentDoc, paymentStatus: "FAILED" | "UNPAID") =>
  RequestModel.updateOne({ _id: payment.requestId, status: "AWAITING_PAYMENT" }, { paymentStatus });

/** For an admin who refused or refunded a risky payment in SSLCommerz. The customer can then pay again. */
export async function rejectHeldPayment(id: string) {
  const payment = await PaymentModel.findById(id);
  if (!payment) throw notFound("Payment");
  if (!payment.onHold) throw conflict("This payment is not on hold.");

  // The gateway may have cleared it in the meantime.
  const latest = await settlePayment(payment.tranId);
  if (latest?.status === "PAID") return latest;

  const rejected = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, status: { $ne: "PAID" }, onHold: true },
    { $set: { status: "FAILED", failureReason: "REJECTED", onHold: false }, $unset: { gatewayUrl: "" } },
    { returnDocument: "after" },
  );
  if (!rejected) throw conflict("This payment just changed. Refresh and try again.");
  await showOnRequest(rejected, "FAILED");
  return rejected;
}
