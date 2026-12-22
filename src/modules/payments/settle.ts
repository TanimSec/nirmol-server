import mongoose from "mongoose";
import { sameAmount } from "../../lib/money.js";
import { notify } from "../notifications/notify.js";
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
    return request;
  });
}

const isDuplicateKey = (error: unknown) =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

/** The customer paid twice for one request. The money must go back, so an admin is told. */
async function markDuplicate(payment: PaymentDoc, proof: Validation) {
  const marked = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, status: { $ne: "PAID" }, failureReason: { $ne: "DUPLICATE" } },
    {
      status: "FAILED",
      failureReason: "DUPLICATE",
      onHold: false,
      method: proof.card_type,
      bankTranId: proof.bank_tran_id,
    },
  );
  const request = marked && (await RequestModel.findById(payment.requestId));
  if (request) {
    await notify(
      request,
      ["ADMINS"],
      "Refund needed",
      `${request.requestNumber} was paid twice. Refund transaction ${payment.tranId} in SSLCommerz.`,
    );
  }
}

/**
 * The only way a payment becomes PAID. The success page, the gateway's own notice and the
 * status check all end here, in any order and any number of times.
 */
export async function settlePayment(tranId: string, valId?: string) {
  const payment = await PaymentModel.findOne({ tranId });
  if (!payment || payment.status === "PAID" || payment.failureReason === "DUPLICATE") return payment;

  const id = valId ?? (await findValidationId(tranId));
  if (!id) return payment;
  const proof = await validatePayment(id);
  if (!matches(payment, proof)) return payment;

  if (proof.risk_level === "1") {
    const held = await PaymentModel.findOneAndUpdate(
      { _id: payment._id, status: "PENDING", onHold: false },
      { onHold: true },
    );
    const request = held && (await RequestModel.findById(payment.requestId));
    if (request) {
      const message = `SSLCommerz marked the payment for ${request.requestNumber} as risky. Review ${tranId} there.`;
      await notify(request, ["ADMINS"], "Payment on hold", message);
    }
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
  const payment = await settlePayment(tranId);
  if (payment?.status !== "PENDING" || payment.onHold) return payment;

  const closed = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, status: "PENDING", onHold: false },
    { $set: { status: "FAILED", failureReason: reason }, $unset: { gatewayUrl: "" } },
    { returnDocument: "after" },
  );
  if (closed) {
    await RequestModel.updateOne(
      { _id: payment.requestId, status: "AWAITING_PAYMENT" },
      { paymentStatus: reason === "FAILED" ? "FAILED" : "UNPAID" },
    );
  }
  return closed ?? PaymentModel.findById(payment._id);
}
