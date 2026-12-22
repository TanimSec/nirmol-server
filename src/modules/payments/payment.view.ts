import type { PaymentDoc } from "./payment.model.js";

/** The gateway's page address and internal IDs stay on the server. */
export const toPayment = (payment: PaymentDoc) => ({
  id: payment.id as string,
  tranId: payment.tranId,
  requestId: payment.requestId,
  requestNumber: payment.requestNumber,
  amount: payment.amount,
  status: payment.status,
  failureReason: payment.failureReason ?? null,
  onHold: payment.onHold,
  method: payment.method ?? null,
  bankTranId: payment.bankTranId ?? null,
  paidAt: payment.paidAt ?? null,
  createdAt: payment.createdAt,
});
