import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NotificationModel } from "../src/modules/notifications/notification.model.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import { RequestModel } from "../src/modules/requests/request.model.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";
import { useFakeGateway } from "./helpers/gateway.js";
import { makeWorld, requestAt, type World } from "./helpers/workflow.js";

useDatabase();
const gateway = useFakeGateway();

let world: World;
let requestId: string;
beforeAll(async () => {
  world = await makeWorld();
});
beforeEach(async () => {
  requestId = (await requestAt(world, "AWAITING_PAYMENT")).id as string;
});

const start = () => world.customer.send("post", `/api/customer/requests/${requestId}/pay`);
const callback = (kind: string, body: Record<string, string>) =>
  api.post(`/api/payments/sslcommerz/${kind}`).type("form").set("Origin", "https://sandbox.sslcommerz.com").send(body);
const saved = async () => {
  const [request, payments] = await Promise.all([
    RequestModel.findById(requestId),
    PaymentModel.find({ requestId }).sort("createdAt"),
  ]);
  return { status: request?.status, paymentStatus: request?.paymentStatus, payments };
};
const open = async () => {
  await start();
  return gateway.lastTranId();
};
const unpaid = { status: "AWAITING_PAYMENT" };
const paid = { status: "PAID", paymentStatus: "PAID" };

describe("starting a payment", () => {
  it("opens a session for the saved fee and ignores an amount from the customer", async () => {
    const response = await start().send({ amount: 1, finalFee: 1 });
    expect(response.status).toBe(200);
    expect(response.body.data.gatewayUrl).toContain("sandbox.sslcommerz.com");
    const { paymentStatus, payments } = await saved();
    expect(paymentStatus).toBe("PENDING");
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amount: 310.5, status: "PENDING" });
  });

  it("opens one session for a double click", async () => {
    const before = gateway.state.sessions;
    await Promise.all([start(), start(), start()]);
    expect(gateway.state.sessions - before).toBe(1);
    expect((await saved()).payments).toHaveLength(1);
  });

  it("does not close an attempt that is still waiting for the gateway", async () => {
    await PaymentModel.create({
      tranId: `waiting-${requestId}`,
      requestId,
      requestNumber: "X",
      customerId: world.customer.user._id,
      amount: 310.5,
    });
    expect((await start()).status).toBe(409);
    expect((await saved()).payments.map((payment) => payment.status)).toEqual(["PENDING"]);
  });

  it("replaces a session that is too old", async () => {
    const tranId = await open();
    const old = new Date(Date.now() - 31 * 60_000);
    await PaymentModel.collection.updateOne({ tranId }, { $set: { createdAt: old } });
    expect((await start()).status).toBe(200);
    const { payments } = await saved();
    expect(payments.map((payment) => payment.failureReason ?? payment.status).sort()).toEqual(["EXPIRED", "PENDING"]);
  });

  it("returns to the open session instead of making another", async () => {
    const first = await start();
    const second = await start();
    expect(second.body.data.gatewayUrl).toBe(first.body.data.gatewayUrl);
  });

  it("is refused before the fee is final and after payment", async () => {
    for (const stage of ["COLLECTED", "PAID"] as const) {
      const { id } = await requestAt(world, stage);
      expect((await world.customer.send("post", `/api/customer/requests/${id}/pay`)).status).toBe(409);
    }
  });

  it("is refused for someone else's request", async () => {
    const stranger = await signedIn("CUSTOMER");
    expect((await stranger.send("post", `/api/customer/requests/${requestId}/pay`)).status).toBe(404);
  });

  it("can be tried again after the gateway was down", async () => {
    gateway.state.down = true;
    expect((await start()).status).toBe(502);
    expect(await saved()).toMatchObject({ ...unpaid, paymentStatus: "UNPAID" });
    gateway.state.down = false;
    expect((await start()).status).toBe(200);
  });
});

describe("a successful payment", () => {
  it("marks payment and request as paid and sends the customer to the result", async () => {
    const response = await callback("success", gateway.pay(await open()));
    const { payments, ...request } = await saved();
    expect(request).toEqual(paid);
    expect(payments[0]).toMatchObject({ status: "PAID", method: "BKASH-BKash" });
    expect(response.status).toBe(303);
    expect(response.headers.location).toContain(`/dashboard/payments/result?payment=${payments[0]?.id}`);

    const notices = await NotificationModel.find({ requestId, title: "Payment completed" });
    expect(notices.map((notice) => String(notice.userId)).sort()).toEqual(
      [world.admin.id, world.customer.id, world.operator.id].sort(),
    );
  });

  it("is processed once when the page, the notice and repeats arrive together", async () => {
    const body = gateway.pay(await open());
    const responses = await Promise.all([
      callback("success", body),
      callback("ipn", body),
      callback("success", body),
      callback("ipn", body),
    ]);
    expect(responses.map((response) => response.status)).toEqual([303, 200, 303, 200]);
    await callback("success", body);

    const { payments, ...request } = await saved();
    expect(request).toEqual(paid);
    expect(payments.map((payment) => payment.status)).toEqual(["PAID"]);
    const notices = await NotificationModel.countDocuments({
      requestId,
      userId: world.customer.id,
      title: "Payment completed",
    });
    expect(notices).toBe(1);
    const history = (await RequestModel.findById(requestId))?.statusHistory ?? [];
    expect(history.filter((entry) => entry.status === "PAID")).toHaveLength(1);
  });

  it.each([
    ["one attempt", false],
    ["a list of attempts", true],
  ])("is found by a status check if the browser never came back, from %s", async (_name, asList) => {
    gateway.state.asList = asList;
    gateway.pay(await open());
    const [payment] = (await saved()).payments;
    const response = await world.customer.send("post", `/api/customer/payments/${payment?.id}/check`);
    expect(response.body.data.status).toBe("PAID");
    expect(await saved()).toMatchObject(paid);
  });
});

describe("payments that must not count", () => {
  it.each([
    ["the amount is lower", { amount: "10.00", currency_amount: "10.00" }],
    ["the currency differs", { currency_type: "USD" }],
    ["the proof is for another transaction", { tran_id: "NRM-OTHER" }],
    ["the gateway did not validate it", { status: "FAILED" }],
  ])("when %s", async (_name, changes) => {
    await callback("success", gateway.pay(await open(), changes));
    expect(await saved()).toMatchObject(unpaid);
    expect((await saved()).payments[0]?.status).toBe("PENDING");
  });

  it("when the success page is called without paying", async () => {
    const tran_id = await open();
    await callback("success", { tran_id, val_id: "made-up", status: "VALID", amount: "310.50" });
    expect(await saved()).toMatchObject(unpaid);
  });

  it("when a real proof from one request is used for another", async () => {
    const first = gateway.pay(await open());
    await callback("success", first);
    requestId = (await requestAt(world, "AWAITING_PAYMENT")).id as string;
    await callback("success", { tran_id: await open(), val_id: first.val_id });
    expect(await saved()).toMatchObject(unpaid);
  });

  it("when a notice is forged", async () => {
    const tran_id = await open();
    expect((await callback("ipn", { tran_id, val_id: "made-up", status: "VALID", amount: "1.00" })).status).toBe(200);
    expect((await callback("ipn", { status: "VALID" })).status).toBe(400);
    expect(await saved()).toMatchObject(unpaid);
    expect((await saved()).payments[0]?.status).toBe("PENDING");
  });

  it("asks for a repeat of a notice it could not check", async () => {
    const body = gateway.pay(await open());
    gateway.state.down = true;
    expect((await callback("ipn", body)).status).toBe(502);
    gateway.state.down = false;
    expect((await callback("ipn", body)).status).toBe(200);
    expect(await saved()).toMatchObject(paid);
  });

  it("holds a risky payment, tells the admin and blocks a second payment", async () => {
    const tran_id = await open();
    await callback("success", gateway.pay(tran_id, { risk_level: "1" }));
    expect(await saved()).toMatchObject(unpaid);
    expect((await saved()).payments[0]).toMatchObject({ status: "PENDING", onHold: true });
    expect(await NotificationModel.exists({ requestId, title: "Payment on hold" })).not.toBeNull();
    expect((await start()).status).toBe(409);

    await callback("success", gateway.pay(tran_id));
    expect(await saved()).toMatchObject(paid);
  });
});

describe("failed and cancelled payments", () => {
  it("can be tried again", async () => {
    for (const [kind, paymentStatus, failureReason] of [
      ["fail", "FAILED", "FAILED"],
      ["cancel", "UNPAID", "CANCELLED"],
    ] as const) {
      const response = await callback(kind, { tran_id: await open() });
      expect(response.status).toBe(303);
      const state = await saved();
      expect(state).toMatchObject({ ...unpaid, paymentStatus });
      expect(state.payments.at(-1)).toMatchObject({ status: "FAILED", failureReason });
    }
    await callback("success", gateway.pay(await open()));
    const { payments, ...request } = await saved();
    expect(request).toEqual(paid);
    expect(payments.map((payment) => payment.status)).toEqual(["FAILED", "FAILED", "PAID"]);
  });

  it("cannot be faked for a payment that went through", async () => {
    const tran_id = await open();
    gateway.pay(tran_id);
    await callback("fail", { tran_id });
    expect(await saved()).toMatchObject(paid);
    await callback("cancel", { tran_id });
    expect(await saved()).toMatchObject(paid);
  });
});

describe("paying twice", () => {
  it("keeps one successful payment and asks the admin to refund the other", async () => {
    const first = await open();
    await callback("cancel", { tran_id: first });
    const second = await open();
    await Promise.all([
      callback("success", gateway.pay(first)),
      callback("success", gateway.pay(second)),
    ]);
    const { payments, ...request } = await saved();
    expect(request).toEqual(paid);
    expect(payments.map((payment) => payment.status).sort()).toEqual(["FAILED", "PAID"]);
    expect(payments.find((payment) => payment.status === "FAILED")?.failureReason).toBe("DUPLICATE");
    expect(await NotificationModel.countDocuments({ requestId, title: "Refund needed" })).toBe(1);
  });

  it("is refused by the database itself", async () => {
    const record = {
      requestId,
      requestNumber: "X",
      customerId: world.customer.user._id,
      amount: 1,
      status: "PAID" as const,
    };
    await PaymentModel.create({ ...record, tranId: "direct-1" });
    await expect(PaymentModel.create({ ...record, tranId: "direct-2" })).rejects.toThrow(/duplicate key/);
  });
});

describe("payments on hold", () => {
  const risky = { risk_level: "1" };

  it("reports a risky payment on an attempt that was already closed", async () => {
    const tran_id = await open();
    await callback("cancel", { tran_id });
    await callback("success", gateway.pay(tran_id, risky));
    expect((await saved()).payments[0]).toMatchObject({ status: "FAILED", onHold: true });
    expect(await NotificationModel.countDocuments({ requestId, title: "Payment on hold" })).toBe(1);
    expect((await start()).status).toBe(409);
  });

  it("lets an admin reject it, after which the customer can pay again", async () => {
    const tran_id = await open();
    const proof = gateway.pay(tran_id, risky);
    await callback("success", proof);
    const list = await world.admin.send("get", `/api/admin/requests/${requestId}/payments`);
    expect(list.body.data[0]).toMatchObject({ tranId: tran_id, onHold: true });

    const path = `/api/admin/payments/${list.body.data[0].id}/reject`;
    expect((await world.customer.send("patch", path)).status).toBe(403);
    expect((await world.admin.send("patch", path)).body.data).toMatchObject({
      status: "FAILED",
      failureReason: "REJECTED",
      onHold: false,
    });
    expect((await world.admin.send("patch", path)).status).toBe(409);

    // A repeated notice does not put it back on hold.
    await callback("ipn", proof);
    expect((await saved()).payments[0]?.onHold).toBe(false);
    await callback("success", gateway.pay(await open()));
    expect(await saved()).toMatchObject(paid);
  });

  it("accepts it instead if the gateway has cleared it", async () => {
    const tran_id = await open();
    await callback("success", gateway.pay(tran_id, risky));
    const [payment] = (await saved()).payments;
    gateway.pay(tran_id);
    const response = await world.admin.send("patch", `/api/admin/payments/${payment?.id}/reject`);
    expect(response.body.data.status).toBe("PAID");
    expect(await saved()).toMatchObject(paid);
  });
});

describe("trouble at the gateway", () => {
  it("does not offer a finished page again when the cancel check fails", async () => {
    const tran_id = await open();
    gateway.state.down = true;
    expect((await callback("cancel", { tran_id })).status).toBe(303);
    const [payment] = (await saved()).payments;
    const check = await world.customer.send("post", `/api/customer/payments/${payment?.id}/check`);
    expect(check.status).toBe(502);
    gateway.state.down = false;

    const old = new Date(Date.now() - 2 * 60_000);
    await PaymentModel.collection.updateOne({ tranId: tran_id }, { $set: { createdAt: old } });
    const again = await start();
    expect(again.status).toBe(200);
    expect(again.body.data.gatewayUrl).not.toContain(tran_id);
  });

  it("closes a newer attempt when the older one is paid", async () => {
    const first = await open();
    await callback("cancel", { tran_id: first });
    await open();
    await callback("success", gateway.pay(first));
    const { payments } = await saved();
    expect(payments.map((payment) => payment.status)).toEqual(["PAID", "FAILED"]);
    expect(payments[1]).toMatchObject({ failureReason: "EXPIRED" });
  });

  it("accepts empty optional fields", async () => {
    await callback("success", gateway.pay(await open(), { card_type: null, bank_tran_id: null, risk_level: null }));
    expect(await saved()).toMatchObject(paid);
  });

  it("shortens long addresses to what the gateway takes", async () => {
    await RequestModel.updateOne({ _id: requestId }, { "pickup.address": "A".repeat(200) });
    await open();
    expect(gateway.state.lastForm.get("cus_add1")).toHaveLength(50);
  });
});

describe("payment history", () => {
  it("shows a customer only their own payments, without gateway internals", async () => {
    await callback("success", gateway.pay(await open()));
    const [payment] = (await saved()).payments;
    const path = `/api/customer/payments/${payment?.id}`;
    const own = await world.customer.send("get", path);
    expect(own.body.data).toMatchObject({ amount: 310.5, status: "PAID", method: "BKASH-BKash" });
    expect(own.body.data).not.toHaveProperty("gatewayUrl");
    expect(own.body.data).not.toHaveProperty("valId");

    const stranger = await signedIn("CUSTOMER");
    expect((await stranger.send("get", path)).status).toBe(404);
    expect((await stranger.send("post", `${path}/check`)).status).toBe(404);
    expect((await stranger.send("get", "/api/customer/payments")).body.meta.total).toBe(0);
  });
});
