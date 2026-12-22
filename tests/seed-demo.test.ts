import { describe, expect, it } from "vitest";
import { DEMO_CUSTOMER, DEMO_OPERATOR } from "../scripts/demo/people.js";
import { seedDemo } from "../scripts/demo/seed.js";
import { getAuth } from "../src/lib/auth.js";
import { today } from "../src/lib/dates.js";
import { addAmounts, calculateFee } from "../src/lib/money.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import { COLLECTED_STATUSES, REQUEST_STATUSES } from "../src/modules/requests/request.constants.js";
import { RequestModel } from "../src/modules/requests/request.model.js";
import { useDatabase } from "./helpers/app.js";

useDatabase();

const password = "Demo-pass-1";

describe("demo data", () => {
  it("follows the same rules as real requests", async () => {
    const added = await seedDemo(password);
    const requests = await RequestModel.find();
    const payments = new Map((await PaymentModel.find()).map((payment) => [String(payment.requestId), payment]));
    expect(added).toEqual({ requests: requests.length, payments: payments.size });
    expect(new Set(requests.map((request) => request.status))).toEqual(new Set(REQUEST_STATUSES));

    for (const request of requests) {
      const collected = COLLECTED_STATUSES.includes(request.status);
      const paid = request.status === "PAID" || request.status === "COMPLETED";
      const fee = calculateFee(request.items.map((item) => ({ kg: item.actualKg ?? 0, pricePerKg: item.unitPrice })));
      expect(request.finalFee).toBe(collected ? fee : undefined);
      expect(request.paymentStatus).toBe(paid ? "PAID" : "UNPAID");
      expect(payments.get(request.id as string)?.amount).toBe(paid ? fee : undefined);
      expect(request.statusHistory.at(-1)?.status).toBe(request.status);
      const times = request.statusHistory.map((entry) => entry.at.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(Math.max(...times)).toBeLessThanOrEqual(Date.now());
      if (request.status === "SCHEDULED") expect((request.schedule?.date ?? "") >= today()).toBe(true);
      for (const { recycling, actualKg } of request.items) {
        expect(recycling?.status).toBe(request.status === "COMPLETED" ? "PROCESSED" : "PENDING");
        if (recycling?.status === "PROCESSED") {
          expect(addAmounts(recycling.recyclableKg ?? 0, recycling.nonRecyclableKg ?? 0)).toBe(actualKg);
          expect(recycling.center?.name).toBeTruthy();
        }
      }
    }
  });

  it("creates logins that work", async () => {
    for (const email of [DEMO_CUSTOMER, DEMO_OPERATOR]) {
      const { user } = await getAuth().api.signInEmail({ body: { email, password } });
      expect(user.email).toBe(email);
    }
  });

  it("refuses to run twice", async () => {
    const before = await RequestModel.countDocuments();
    await expect(seedDemo(password)).rejects.toThrow("already has collection requests");
    expect(await RequestModel.countDocuments()).toBe(before);
  });
});
