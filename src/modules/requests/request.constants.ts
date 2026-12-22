export const REQUEST_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "SCHEDULED",
  "COLLECTED",
  "AWAITING_PAYMENT",
  "PAID",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PAYMENT_STATUSES = ["UNPAID", "PENDING", "PAID", "FAILED"] as const;

export const PROCESSING_STATUSES = ["PENDING", "PROCESSED"] as const;

/** The payment gateway accepts single payments between these amounts, in taka. */
export const FEE_LIMITS = { min: 10, max: 500_000 };
