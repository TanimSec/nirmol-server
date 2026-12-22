import type { Types } from "mongoose";
import { AreaModel } from "../catalog/area.model.js";
import { UserModel } from "../users/user.model.js";
import { amountPaid, monthlyRevenue } from "./payment-stats.js";
import { areaTotals, centerPerformance } from "./place-stats.js";
import { monthlyRequests, statusCounts, sumCounts } from "./request-stats.js";
import { monthlyCollection, wasteByCategory, wasteTotals } from "./waste-stats.js";

export async function customerSummary(customerId: Types.ObjectId) {
  const scope = { "customer.id": customerId };
  const [byStatus, waste, paid] = await Promise.all([
    statusCounts(scope),
    wasteTotals(scope),
    amountPaid({ customerId }),
  ]);
  return {
    totalRequests: sumCounts(byStatus),
    pendingRequests: byStatus.REQUESTED,
    scheduledPickups: byStatus.SCHEDULED,
    completedRequests: byStatus.COMPLETED,
    ...waste,
    amountPaid: paid,
    byStatus,
  };
}

export async function operatorSummary(operatorId: Types.ObjectId) {
  const scope = { "operator.id": operatorId };
  const [byStatus, waste, byCategory, monthly] = await Promise.all([
    statusCounts(scope),
    wasteTotals(scope),
    wasteByCategory(scope),
    monthlyCollection(scope),
  ]);
  return {
    totalAssigned: sumCounts(byStatus),
    newRequests: byStatus.APPROVED,
    scheduledPickups: byStatus.SCHEDULED,
    /** Weighed, but not completed yet. */
    collectedRequests: byStatus.COLLECTED + byStatus.AWAITING_PAYMENT + byStatus.PAID,
    completedRequests: byStatus.COMPLETED,
    ...waste,
    byStatus,
    byCategory,
    monthly,
  };
}

export async function adminSummary() {
  const [customers, operators, byStatus, waste, revenue] = await Promise.all([
    UserModel.countDocuments({ role: "CUSTOMER" }),
    UserModel.countDocuments({ role: "OPERATOR" }),
    statusCounts({}),
    wasteTotals({}),
    amountPaid({}),
  ]);
  return {
    customers,
    operators,
    totalRequests: sumCounts(byStatus),
    pendingRequests: byStatus.REQUESTED,
    scheduledPickups: byStatus.SCHEDULED,
    completedRequests: byStatus.COMPLETED,
    ...waste,
    revenue,
    byStatus,
  };
}

export async function adminAnalytics() {
  const [requests, collection, revenue, byCategory, areas, centers] = await Promise.all([
    monthlyRequests({}),
    monthlyCollection({}),
    monthlyRevenue(),
    wasteByCategory({}),
    areaTotals(),
    centerPerformance(),
  ]);
  return {
    // All three lists cover the same months in the same order.
    monthly: requests.map((month, index) => ({ ...month, ...collection[index], ...revenue[index] })),
    byCategory,
    areas,
    centers,
  };
}

/** Totals that visitors may see. No names, money or unfinished work. */
export async function publicImpact() {
  const [byStatus, waste, areas] = await Promise.all([
    statusCounts({}),
    wasteTotals({}),
    AreaModel.countDocuments({ isActive: true }),
  ]);
  return { completedRequests: byStatus.COMPLETED, ...waste, areas };
}
