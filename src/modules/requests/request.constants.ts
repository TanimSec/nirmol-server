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

/** The waste has been weighed. */
export const COLLECTED_STATUSES: RequestStatus[] = ["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"];

/** Nothing more will happen to the request. */
export const CLOSED_STATUSES: RequestStatus[] = ["COMPLETED", "REJECTED", "CANCELLED"];

export const PAYMENT_STATUSES = ["UNPAID", "PENDING", "PAID", "FAILED"] as const;

export const PROCESSING_STATUSES = ["PENDING", "PROCESSED"] as const;

/** The payment gateway accepts single payments between these amounts, in taka. */
export const FEE_LIMITS = { min: 10, max: 500_000 };
