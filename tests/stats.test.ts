import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import { dayInDhaka, lastMonths } from "../src/lib/dates.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import type { RequestStatus } from "../src/modules/requests/request.constants.js";
import { RequestModel } from "../src/modules/requests/request.model.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";
import { makeWorld, type World } from "./helpers/workflow.js";

useDatabase();

const months = lastMonths(12);
const thisMonth = months[11] as string;
const lastMonth = months[10] as string;
const centerA = { id: new Types.ObjectId(), name: "Center A" };
const centerB = { id: new Types.ObjectId(), name: "Center B" };

let world: World;
let other: Awaited<ReturnType<typeof signedIn>>;
let secondOperator: Awaited<ReturnType<typeof signedIn>>;
let number = 0;

interface Item {
  category: "plastic" | "paper";
  actualKg?: number;
  recyclableKg?: number;
  center?: typeof centerA;
}

interface Fixture {
  status: RequestStatus;
  month: string;
  items: Item[];
  fee?: number;
  mine?: boolean;
  operator?: typeof secondOperator;
}

async function add({ status, month, items, fee, mine = true, operator = world.operator }: Fixture) {
  const customer = mine ? world.customer : other;
  const person = ({ user }: typeof other) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    phone: "+8801712345678",
  });
  // 1 am in Dhaka on the first is still the previous month in UTC.
  const at = new Date(`${month}-01T01:00:00+06:00`);
  const paid = status === "PAID" || status === "COMPLETED";
  const request = await RequestModel.create({
    requestNumber: `T-${++number}`,
    customer: person(customer),
    ...(status !== "REQUESTED" && { operator: person(operator) }),
    items: items.map(({ category, actualKg, recyclableKg, center }) => ({
      category: world[category]._id,
      name: category,
      categoryImage: "/images/paper.jpg",
      streamColor: "paper",
      unitPrice: 10,
      estimatedKg: 5,
      actualKg,
      ...(recyclableKg !== undefined && {
        recycling: {
          status: "PROCESSED",
          recyclableKg,
          nonRecyclableKg: Math.round(((actualKg ?? 0) - recyclableKg) * 100) / 100,
          center,
          processedAt: at,
        },
      }),
    })),
    pickup: {
      address: "House 1, Road 1",
      area: { id: world.area._id, name: world.area.name, city: world.area.city },
      preferredDate: `${month}-01`,
      preferredSlot: "10:00-12:00",
    },
    ...(items[0]?.actualKg !== undefined && { collected: { date: `${month}-01` } }),
    estimatedFee: 50,
    finalFee: fee,
    status,
    paymentStatus: paid ? "PAID" : "UNPAID",
    createdAt: at,
  });
  if (paid) {
    await PaymentModel.create({
      tranId: `T-${number}`,
      requestId: request._id,
      requestNumber: request.requestNumber,
      customerId: customer.user._id,
      amount: fee,
      status: "PAID",
      paidAt: at,
    });
  }
  return request;
}

beforeAll(async () => {
  world = await makeWorld();
  [other, secondOperator] = await Promise.all([signedIn("CUSTOMER"), signedIn("OPERATOR")]);

  await add({ status: "REQUESTED", month: thisMonth, items: [{ category: "plastic" }] });
  await add({ status: "SCHEDULED", month: thisMonth, items: [{ category: "paper" }] });
  await add({ status: "REJECTED", month: thisMonth, items: [{ category: "paper" }] });
  // 0.1 + 0.2 must come out as 0.3.
  await add({
    status: "COLLECTED",
    month: thisMonth,
    fee: 3,
    items: [{ category: "plastic", actualKg: 0.1 }, { category: "paper", actualKg: 0.2 }],
  });
  await add({
    status: "COMPLETED",
    month: lastMonth,
    fee: 310.55,
    items: [
      { category: "plastic", actualKg: 10, recyclableKg: 8, center: centerA },
      { category: "paper", actualKg: 20, recyclableKg: 19.5, center: centerB },
    ],
  });
  // Someone else's, with another operator. One item is processed and one is waiting.
  await add({
    status: "PAID",
    month: thisMonth,
    fee: 100.1,
    mine: false,
    operator: secondOperator,
    items: [
      { category: "plastic", actualKg: 6, recyclableKg: 3, center: centerA },
      { category: "paper", actualKg: 4 },
    ],
  });
  const failed = await add({ status: "AWAITING_PAYMENT", month: thisMonth, fee: 40, mine: false, operator: secondOperator, items: [{ category: "paper", actualKg: 4 }] });
  await PaymentModel.create({
    tranId: "T-failed",
    requestId: failed._id,
    requestNumber: failed.requestNumber,
    customerId: other.user._id,
    amount: 40,
    status: "FAILED",
    failureReason: "CANCELLED",
  });
});

describe("months", () => {
  it("lists twelve months in order and ends with the current one", () => {
    expect(months).toHaveLength(12);
    expect(thisMonth).toBe(dayInDhaka().slice(0, 7));
    expect([...months].sort()).toEqual(months);
    expect(new Set(months).size).toBe(12);
  });
});

describe("customer statistics", () => {
  it("counts only the customer's own records", async () => {
    const { body } = await world.customer.send("get", "/api/customer/stats");
    expect(body.data).toMatchObject({
      totalRequests: 5,
      pendingRequests: 1,
      scheduledPickups: 1,
      completedRequests: 1,
      collectedKg: 30.3,
      recyclableKg: 27.5,
      nonRecyclableKg: 2.5,
      amountPaid: 310.55,
    });
    expect(body.data.byStatus).toMatchObject({ REJECTED: 1, COLLECTED: 1, CANCELLED: 0 });
  });

  it("shows zeros to a new customer", async () => {
    const fresh = await signedIn("CUSTOMER");
    const { body } = await fresh.send("get", "/api/customer/stats");
    expect(body.data).toMatchObject({ totalRequests: 0, collectedKg: 0, amountPaid: 0 });
  });
});

describe("operator statistics", () => {
  it("counts only assigned work", async () => {
    const { body } = await secondOperator.send("get", "/api/operator/stats");
    expect(body.data).toMatchObject({
      totalAssigned: 2,
      newRequests: 0,
      scheduledPickups: 0,
      collectedRequests: 2,
      completedRequests: 0,
      collectedKg: 14,
      recyclableKg: 3,
      nonRecyclableKg: 3,
    });
    expect(body.data.byCategory.map((row: { name: string; collectedKg: number }) => [row.name, row.collectedKg]))
      .toEqual([["paper", 8], ["plastic", 6]]);
    expect(body.data.monthly.at(-1)).toEqual({ month: thisMonth, pickups: 2, collectedKg: 14 });
    expect(body.data.monthly.at(-2)).toEqual({ month: lastMonth, pickups: 0, collectedKg: 0 });
  });
});

describe("admin statistics", () => {
  it("adds up the whole platform", async () => {
    const { body } = await world.admin.send("get", "/api/admin/stats");
    expect(body.data).toMatchObject({
      customers: 3,
      operators: 2,
      totalRequests: 7,
      pendingRequests: 1,
      scheduledPickups: 1,
      completedRequests: 1,
      collectedKg: 44.3,
      recyclableKg: 30.5,
      nonRecyclableKg: 5.5,
      revenue: 410.65,
    });
  });

  it("groups by month in Dhaka time, category, area and center", async () => {
    const { body } = await world.admin.send("get", "/api/admin/analytics");
    const { monthly, byCategory, areas, centers } = body.data;
    expect(monthly).toHaveLength(12);
    expect(monthly.at(-1)).toEqual({ month: thisMonth, requests: 6, pickups: 3, collectedKg: 14.3, revenue: 100.1 });
    expect(monthly.at(-2)).toEqual({ month: lastMonth, requests: 1, pickups: 1, collectedKg: 30, revenue: 310.55 });
    expect(monthly[0]).toEqual({ month: months[0], requests: 0, pickups: 0, collectedKg: 0, revenue: 0 });
    expect(byCategory).toEqual([
      expect.objectContaining({ name: "paper", collectedKg: 28.2, recyclableKg: 19.5, nonRecyclableKg: 0.5 }),
      expect.objectContaining({ name: "plastic", collectedKg: 16.1, recyclableKg: 11, nonRecyclableKg: 5 }),
    ]);
    expect(areas).toEqual([
      expect.objectContaining({ id: world.area.id, requests: 7, completed: 1, collectedKg: 44.3, revenue: 410.65 }),
    ]);
    expect(centers).toEqual([
      expect.objectContaining({ name: "Center B", batches: 1, collectedKg: 20, recoveryRate: 97.5 }),
      expect.objectContaining({ name: "Center A", batches: 2, collectedKg: 16, recoveryRate: 68.8 }),
    ]);
  });

  it("is closed to other roles", async () => {
    for (const path of ["stats", "analytics"]) {
      expect((await api.get(`/api/admin/${path}`)).status).toBe(401);
      expect((await world.customer.send("get", `/api/admin/${path}`)).status).toBe(403);
      expect((await world.operator.send("get", `/api/admin/${path}`)).status).toBe(403);
    }
  });
});

describe("public impact", () => {
  it("shows totals without money or people", async () => {
    const { body } = await api.get("/api/impact");
    expect(body.data).toEqual({
      completedRequests: 1,
      collectedKg: 44.3,
      recyclableKg: 30.5,
      nonRecyclableKg: 5.5,
      areas: 1,
    });
  });
});
