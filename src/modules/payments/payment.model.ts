import { model, Schema } from "mongoose";
import { jsonOptions } from "../../lib/schema-options.js";

export const PAYMENT_FAILURES = [
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "GATEWAY_ERROR",
  /** Paid at the gateway, but the request was already paid. An admin must refund it. */
  "DUPLICATE",
  /** Held as risky, then refused by an admin. */
  "REJECTED",
] as const;

const paymentSchema = new Schema(
  {
    tranId: { type: String, required: true, unique: true },
    requestId: { type: Schema.Types.ObjectId, required: true },
    requestNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "BDT" },
    status: { type: String, enum: ["PENDING", "PAID", "FAILED"], default: "PENDING" },
    failureReason: { type: String, enum: PAYMENT_FAILURES },
    /** Paid, but the gateway marked it as risky. Blocks new attempts until it is cleared or rejected. */
    onHold: { type: Boolean, default: false },
    gatewayUrl: String,
    method: String,
    valId: String,
    bankTranId: String,
    paidAt: Date,
  },
  { timestamps: true, ...jsonOptions },
);

// The database itself refuses a second successful payment, a second open one, and a reused validation ID.
paymentSchema.index(
  { requestId: 1 },
  { unique: true, name: "one_paid_per_request", partialFilterExpression: { status: "PAID" } },
);
paymentSchema.index(
  { requestId: 1, status: 1 },
  { unique: true, name: "one_open_per_request", partialFilterExpression: { status: "PENDING" } },
);
paymentSchema.index(
  { valId: 1 },
  { unique: true, partialFilterExpression: { valId: { $type: "string" } } },
);
paymentSchema.index({ customerId: 1, createdAt: -1 });

export const PaymentModel = model("Payment", paymentSchema);
export type PaymentDoc = InstanceType<typeof PaymentModel>;
