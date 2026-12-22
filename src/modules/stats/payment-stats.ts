import type { QueryFilter } from "mongoose";
import { PaymentModel, type PaymentDoc } from "../payments/payment.model.js";
import { everyMonth, keyAs, monthOf, rounded, sinceFirstMonth } from "./pipeline.js";

/** Counts only payments the gateway confirmed. */
export async function amountPaid(scope: QueryFilter<PaymentDoc>) {
  const [row] = await PaymentModel.aggregate<{ total: number }>([
    { $match: { $and: [scope, { status: "PAID" }] } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
    rounded("total"),
  ]);
  return row?.total ?? 0;
}

export async function monthlyRevenue() {
  const rows = await PaymentModel.aggregate<{ month: string; revenue: number }>([
    { $match: { status: "PAID", paidAt: sinceFirstMonth() } },
    { $group: { _id: monthOf("$paidAt"), revenue: { $sum: "$amount" } } },
    rounded("revenue"),
    ...keyAs("month"),
  ]);
  return everyMonth(rows, { revenue: 0 });
}
