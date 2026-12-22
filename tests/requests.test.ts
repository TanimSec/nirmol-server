import { beforeAll, describe, expect, it } from "vitest";
import { daysFromToday, today } from "../src/lib/dates.js";
import { CategoryModel } from "../src/modules/catalog/category.model.js";
import { AreaModel } from "../src/modules/catalog/area.model.js";
import { NotificationModel } from "../src/modules/notifications/notification.model.js";
import { TRANSITIONS } from "../src/modules/requests/transition.js";
import { REQUEST_STATUSES } from "../src/modules/requests/request.constants.js";
import { RequestModel } from "../src/modules/requests/request.model.js";
import { signedIn, useDatabase } from "./helpers/app.js";
import { makeCategory, makeCenter } from "./helpers/fixtures.js";
import { makeWorld, requestAt, requestBody, type World } from "./helpers/workflow.js";

useDatabase();

let world: World;
beforeAll(async () => {
  world = await makeWorld();
});

const create = (body: object) => world.customer.send("post", "/api/customer/requests").send(body);

describe("creating a request", () => {
  it("saves people, prices and the fee calculated here", async () => {
    const response = await create(requestBody(world));
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      status: "REQUESTED",
      paymentStatus: "UNPAID",
      estimatedFee: 330,
      customer: { id: world.customer.id, name: world.customer.user.name },
      items: [{ unitPrice: 15 }, { unitPrice: 12 }],
    });
    expect(response.body.data.requestNumber).toMatch(/^NRM-\d{4}-\d{6}$/);
    expect(response.body.data.statusHistory).toHaveLength(1);
  });

  it("never gives two requests the same number", async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, () => create(requestBody(world))));
    const numbers = responses.map((response) => response.body.data.requestNumber);
    expect(new Set(numbers).size).toBe(8);
  });

  it("refuses prices, fees, status and operators sent by the customer", async () => {
    const body = requestBody(world);
    for (const extra of [{ estimatedFee: 1 }, { status: "PAID" }, { operator: world.operator.id }]) {
      expect((await create({ ...body, ...extra })).status).toBe(400);
    }
    const items = [{ ...body.items[0], unitPrice: 0.01 }];
    expect((await create({ ...body, items })).status).toBe(400);
  });

  it("refuses inactive categories and areas", async () => {
    const hidden = await makeCategory({ isActive: false });
    const body = requestBody(world);
    expect((await create({ ...body, items: [{ category: hidden.id, estimatedKg: 5 }] })).status).toBe(400);

    await AreaModel.updateOne({ _id: world.area._id }, { isActive: false });
    expect((await create(body)).status).toBe(400);
    await AreaModel.updateOne({ _id: world.area._id }, { isActive: true });
  });

  it("refuses bad quantities, repeats and dates", async () => {
    const body = requestBody(world);
    const [item] = body.items;
    const withPickup = (preferredDate: string) => ({ ...body, pickup: { ...body.pickup, preferredDate } });
    const bad = [
      { ...body, items: [] },
      { ...body, items: [item, item] },
      { ...body, items: [{ ...item, estimatedKg: 0 }] },
      { ...body, items: [{ ...item, estimatedKg: 0.5 }] },
      withPickup(today()),
      withPickup("2020-01-01"),
      withPickup("2026-02-30"),
    ];
    for (const [index, value] of bad.entries()) {
      expect((await create(value)).status, `case ${index}`).toBe(400);
    }
  });

  it("asks for a phone number first", async () => {
    const { send } = await signedIn("CUSTOMER", { phone: null });
    const response = await send("post", "/api/customer/requests").send(requestBody(world));
    expect(response.status).toBe(400);
    expect(response.body.message).toContain("phone");
  });
});

describe("the whole workflow", () => {
  it("goes from request to completed and tells the right people", async () => {
    const { admin, operator, customer } = world;
    const { id, items } = (await create(requestBody(world))).body.data;
    const path = `/api/operator/requests/${id}`;

    const approved = await admin.send("patch", `/api/admin/requests/${id}/approve`).send({ operator: operator.id });
    expect(approved.body.data).toMatchObject({ status: "APPROVED", operator: { id: operator.id } });

    const slot = { date: daysFromToday(1), slot: "08:00-10:00" };
    const scheduled = await operator.send("patch", `${path}/schedule`).send(slot);
    expect(scheduled.body.data).toMatchObject({ status: "SCHEDULED", schedule: slot });

    // The saved price counts, even if the admin changes it meanwhile.
    await CategoryModel.updateOne({ _id: world.plastic._id }, { pricePerKg: 99 });
    const collected = await operator.send("patch", `${path}/collect`).send({
      date: today(),
      items: [{ id: items[0].id, actualKg: 9.5 }, { id: items[1].id, actualKg: 14 }],
      notes: "Handed over at the gate",
    });
    await CategoryModel.updateOne({ _id: world.plastic._id }, { pricePerKg: 15 });
    expect(collected.body.data).toMatchObject({ status: "COLLECTED", finalFee: 310.5, paymentStatus: "UNPAID" });

    const confirmed = await operator.send("patch", `${path}/confirm-fee`).send({ finalFee: 1 });
    expect(confirmed.body.data).toMatchObject({ status: "AWAITING_PAYMENT", finalFee: 310.5 });

    await RequestModel.updateOne({ _id: id }, { status: "PAID", paymentStatus: "PAID" });
    const center = await makeCenter();
    const recycle = (item: { id: string }, body: object) =>
      operator.send("patch", `${path}/items/${item.id}/recycling`).send(body);
    await recycle(items[0], { recyclableKg: 7.25, nonRecyclableKg: 2.25, center: center.id });

    expect((await operator.send("patch", `${path}/complete`)).status).toBe(409);
    await recycle(items[1], { recyclableKg: 14, nonRecyclableKg: 0 });
    const done = await operator.send("patch", `${path}/complete`);
    expect(done.body.data.status).toBe("COMPLETED");

    const seen = (await customer.send("get", `/api/customer/requests/${id}`)).body.data;
    expect(seen.items[0].recycling).toMatchObject({
      status: "PROCESSED",
      recyclableKg: 7.25,
      center: { name: center.name },
    });
    expect(seen.statusHistory.map((entry: { status: string }) => entry.status)).toEqual([
      "REQUESTED",
      "APPROVED",
      "SCHEDULED",
      "COLLECTED",
      "AWAITING_PAYMENT",
      "COMPLETED",
    ]);

    const titles = async (userId: string) =>
      (await NotificationModel.find({ userId, requestId: id }).sort("createdAt")).map((n) => n.title);
    expect(await titles(customer.id)).toEqual([
      "Request approved",
      "Pickup scheduled",
      "Waste collected",
      "Payment due",
      "Recycling completed",
    ]);
    expect(await titles(operator.id)).toEqual(["New pickup assigned"]);
    expect(await titles(admin.id)).toEqual(["New collection request", "Recycling completed"]);
  });
});

describe("status rules", () => {
  it("refuses every action from every status that does not allow it", async () => {
    const { admin, operator, customer } = world;
    const request = await requestAt(world, "PAID");
    const { id } = request;
    const [item] = request.items;
    const other = await signedIn("OPERATOR");
    const work = `/api/operator/requests/${id}`;
    const manage = `/api/admin/requests/${id}`;

    const attempts = {
      approve: () => admin.send("patch", `${manage}/approve`).send({ operator: operator.id }),
      reject: () => admin.send("patch", `${manage}/reject`).send({ reason: "Not possible" }),
      cancel: () => customer.send("patch", `/api/customer/requests/${id}/cancel`),
      reassign: () => admin.send("patch", `${manage}/reassign`).send({ operator: other.id }),
      schedule: () => operator.send("patch", `${work}/schedule`).send({ date: today(), slot: "08:00-10:00" }),
      collect: () => operator.send("patch", `${work}/collect`).send({ date: today(), items: [] }),
      confirmFee: () => operator.send("patch", `${work}/confirm-fee`),
      recycle: () =>
        operator
          .send("patch", `${work}/items/${String(item?._id)}/recycling`)
          .send({ recyclableKg: 9.5, nonRecyclableKg: 0 }),
      complete: () => operator.send("patch", `${work}/complete`),
    };

    for (const [action, attempt] of Object.entries(attempts)) {
      const allowed: readonly string[] = TRANSITIONS[action as keyof typeof attempts].from;
      for (const status of REQUEST_STATUSES.filter((value) => !allowed.includes(value))) {
        await RequestModel.updateOne({ _id: id }, { status });
        const response = await attempt();
        expect(response.status, `${action} while ${status}`).toBe(409);
        expect((await RequestModel.findById(id))?.status, `${action} while ${status}`).toBe(status);
      }
    }
  });

  it("lets an admin and the customer cancel before collection", async () => {
    for (const stage of ["REQUESTED", "APPROVED", "SCHEDULED"] as const) {
      const { id } = await requestAt(world, stage);
      const response = await world.customer.send("patch", `/api/customer/requests/${id}/cancel`);
      expect(response.body.data.status, stage).toBe("CANCELLED");
    }
    const { id } = await requestAt(world, "SCHEDULED");
    const response = await world.admin.send("patch", `/api/admin/requests/${id}/cancel`).send({ reason: "Road closed" });
    expect(response.body.data.status).toBe("CANCELLED");
  });

  it("needs a reason to reject and saves it", async () => {
    const { id } = await requestAt(world, "REQUESTED");
    const reject = (body: object) => world.admin.send("patch", `/api/admin/requests/${id}/reject`).send(body);
    expect((await reject({})).status).toBe(400);
    const response = await reject({ reason: "We do not collect construction waste" });
    expect(response.body.data).toMatchObject({
      status: "REJECTED",
      rejectionReason: "We do not collect construction waste",
    });
    const notice = { requestId: id, userId: world.customer.id, title: "Request rejected" };
    expect(await NotificationModel.exists(notice)).not.toBeNull();
  });

  it("applies one of two decisions made at the same moment", async () => {
    const { id } = await requestAt(world, "REQUESTED");
    const [approve, cancel] = await Promise.all([
      world.admin.send("patch", `/api/admin/requests/${id}/approve`).send({ operator: world.operator.id }),
      world.admin.send("patch", `/api/admin/requests/${id}/reject`).send({ reason: "Out of our area" }),
    ]);
    const saved = await RequestModel.findById(id);
    if (approve.status === 200 && cancel.status === 200) {
      // Rejecting after approval is allowed, so both may pass one after the other.
      expect(saved?.status).toBe("REJECTED");
    } else {
      expect([approve.status, cancel.status].sort()).toEqual([200, 409]);
    }
  });
});

describe("assigning", () => {
  it("accepts active operators only", async () => {
    const { id } = await requestAt(world, "REQUESTED");
    const inactive = await signedIn("OPERATOR", { status: "INACTIVE" });
    for (const operator of [world.customer.id, inactive.id, "nope"]) {
      const response = await world.admin.send("patch", `/api/admin/requests/${id}/approve`).send({ operator });
      expect(response.status).toBe(400);
    }
  });

  it("moves the request to the new operator and keeps the schedule", async () => {
    const { id } = await requestAt(world, "SCHEDULED");
    const next = await signedIn("OPERATOR", { name: "Second Operator" });
    const response = await world.admin.send("patch", `/api/admin/requests/${id}/reassign`).send({ operator: next.id });
    expect(response.body.data).toMatchObject({ status: "SCHEDULED", operator: { id: next.id } });
    expect(response.body.data.schedule.slot).toBe("08:00-10:00");
    expect((await world.operator.send("get", `/api/operator/requests/${id}`)).status).toBe(404);
    expect((await next.send("get", `/api/operator/requests/${id}`)).status).toBe(200);
  });
});

describe("recording weights", () => {
  it("refuses incomplete, foreign, zero and future records", async () => {
    const request = await requestAt(world, "SCHEDULED");
    const [first, second] = request.items.map((item) => String(item._id)) as [string, string];
    const collect = (body: object) =>
      world.operator.send("patch", `/api/operator/requests/${request.id}/collect`).send({ date: today(), ...body });
    const good = [{ id: first, actualKg: 9.5 }, { id: second, actualKg: 14 }];

    expect((await collect({ items: [good[0]] })).status).toBe(400);
    expect((await collect({ items: [good[0], good[0]] })).status).toBe(400);
    expect((await collect({ items: [good[0], { id: request.id, actualKg: 5 }] })).status).toBe(400);
    expect((await collect({ items: good.map((item) => ({ ...item, actualKg: 0 })), notes: "x" })).status).toBe(400);
    expect((await collect({ items: good.map((item) => ({ ...item, actualKg: -5 })) })).status).toBe(400);
    expect((await collect({ items: good, date: daysFromToday(1) })).status).toBe(400);
    expect((await collect({ items: good, date: daysFromToday(-3) })).status).toBe(400);
    expect((await collect({ items: good, finalFee: 20 })).status).toBe(400);
    expect((await RequestModel.findById(request.id))?.status).toBe("SCHEDULED");
  });

  it("asks for a note when a weight is far from the estimate", async () => {
    const request = await requestAt(world, "SCHEDULED");
    const [first, second] = request.items.map((item) => String(item._id));
    const body = { date: today(), items: [{ id: first, actualKg: 30 }, { id: second, actualKg: 15 }] };
    const path = `/api/operator/requests/${request.id}/collect`;
    const refused = await world.operator.send("patch", path).send(body);
    expect(refused.status).toBe(400);
    expect(refused.body.details).toHaveProperty("notes");
    const accepted = await world.operator.send("patch", path).send({ ...body, notes: "Customer added more" });
    expect(accepted.body.data.finalFee).toBe(630);
  });
});

describe("recording recycling", () => {
  it("needs the two weights to add up exactly", async () => {
    const request = await requestAt(world, "PAID");
    const path = `/api/operator/requests/${request.id}/items/${String(request.items[0]?._id)}/recycling`;
    const record = (body: object) => world.operator.send("patch", path).send(body);
    expect((await record({ recyclableKg: 9, nonRecyclableKg: 0.4 })).status).toBe(400);
    expect((await record({ recyclableKg: 9, nonRecyclableKg: 0.6 })).status).toBe(400);
    expect((await record({ recyclableKg: 10.5, nonRecyclableKg: -1 })).status).toBe(400);
    expect((await record({ recyclableKg: 9.4, nonRecyclableKg: 0.1 })).status).toBe(200);
  });

  it("accepts only active centers that take the category", async () => {
    const request = await requestAt(world, "PAID");
    const path = `/api/operator/requests/${request.id}/items/${String(request.items[0]?._id)}/recycling`;
    const [closed, paperOnly, plasticToo] = await Promise.all([
      makeCenter({ isActive: false }),
      makeCenter({ acceptedCategories: [world.paper._id] }),
      makeCenter({ acceptedCategories: [world.plastic._id] }),
    ]);
    const record = (center: string) =>
      world.operator.send("patch", path).send({ recyclableKg: 9.5, nonRecyclableKg: 0, center });
    expect((await record(closed.id)).status).toBe(400);
    expect((await record(paperOnly.id)).status).toBe(400);
    expect((await record(plasticToo.id)).status).toBe(200);
  });
});

describe("ownership", () => {
  it("hides one person's requests from another", async () => {
    const { id } = await requestAt(world, "SCHEDULED");
    const stranger = await signedIn("CUSTOMER");
    const otherOperator = await signedIn("OPERATOR");
    expect((await stranger.send("get", `/api/customer/requests/${id}`)).status).toBe(404);
    expect((await stranger.send("patch", `/api/customer/requests/${id}/cancel`)).status).toBe(404);
    expect((await stranger.send("get", "/api/customer/requests")).body.meta.total).toBe(0);
    const work = `/api/operator/requests/${id}`;
    expect((await otherOperator.send("get", work)).status).toBe(404);
    expect((await otherOperator.send("patch", `${work}/confirm-fee`)).status).toBe(404);
    expect((await otherOperator.send("get", "/api/operator/requests")).body.meta.total).toBe(0);
  });

  it("keeps each role out of the others' endpoints", async () => {
    const { admin, operator, customer } = world;
    const checks = [
      [customer, "/api/operator/requests"],
      [customer, "/api/admin/requests"],
      [operator, "/api/customer/requests"],
      [operator, "/api/admin/requests"],
      [admin, "/api/customer/requests"],
      [admin, "/api/operator/requests"],
    ] as const;
    for (const [client, path] of checks) expect((await client.send("get", path)).status).toBe(403);
  });
});

describe("finding requests", () => {
  it("searches by number and customer name, and filters", async () => {
    const zara = await signedIn("CUSTOMER", { name: "Zara Unique" });
    const created = await zara.send("post", "/api/customer/requests").send(requestBody(world));
    const { requestNumber } = created.body.data;
    const list = async (query: string) =>
      (await world.admin.send("get", `/api/admin/requests?${query}`)).body.meta.total;
    expect(await list("q=zara")).toBe(1);
    expect(await list(`q=${requestNumber}`)).toBe(1);
    expect(await list("q=zara&status=REQUESTED&paymentStatus=UNPAID")).toBe(1);
    expect(await list("q=zara&status=PAID")).toBe(0);
    expect(await list(`q=zara&category=${world.paper.id}&area=${world.area.id}`)).toBe(1);
    expect(await list(`q=zara&from=${today()}&to=${today()}`)).toBe(1);
    expect(await list(`q=zara&to=${daysFromToday(-1)}`)).toBe(0);
  });
});

describe("records in use", () => {
  it("cannot be deleted", async () => {
    await requestAt(world, "REQUESTED");
    for (const path of [`categories/${world.plastic.id}`, `areas/${world.area.id}`]) {
      expect((await world.admin.send("delete", `/api/admin/${path}`)).status).toBe(409);
    }
    expect((await world.admin.send("delete", "/api/admin/requests/x")).status).toBe(404);
  });
});

describe("notifications", () => {
  it("belong to one user", async () => {
    await requestAt(world, "APPROVED");
    const { customer, operator } = world;
    const list = await customer.send("get", "/api/notifications");
    expect(list.body.meta.unread).toBeGreaterThan(0);
    const [first] = list.body.data;
    expect((await operator.send("patch", `/api/notifications/${first.id}/read`)).status).toBe(404);
    expect((await customer.send("patch", `/api/notifications/${first.id}/read`)).status).toBe(200);
    await customer.send("patch", "/api/notifications/read-all");
    expect((await customer.send("get", "/api/notifications")).body.meta.unread).toBe(0);
  });
});
