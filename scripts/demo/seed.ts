import mongoose from "mongoose";
import { AreaModel } from "../../src/modules/catalog/area.model.js";
import { CategoryModel } from "../../src/modules/catalog/category.model.js";
import { CenterModel } from "../../src/modules/catalog/center.model.js";
import { PaymentModel } from "../../src/modules/payments/payment.model.js";
import { nextRequestNumber } from "../../src/modules/requests/request-number.js";
import type { RequestStatus } from "../../src/modules/requests/request.constants.js";
import { RequestModel } from "../../src/modules/requests/request.model.js";
import { buildRequest } from "./build-request.js";
import { seedCatalog } from "./catalog.js";
import { seedPeople } from "./people.js";
import { createRandom, type Random } from "./random.js";

const DAYS = 175;

/** Recent requests are still moving. Older ones are finished. */
function statusFor(daysAgo: number, random: Random): RequestStatus {
  if (daysAgo <= 1) return "REQUESTED";
  if (daysAgo <= 3) return "APPROVED";
  if (daysAgo <= 5) return "SCHEDULED";
  if (daysAgo <= 6) return "COLLECTED";
  if (daysAgo <= 8) return "AWAITING_PAYMENT";
  if (daysAgo <= 10) return "PAID";
  if (random.chance(0.06)) return "REJECTED";
  return random.chance(0.07) ? "CANCELLED" : "COMPLETED";
}

/** Fills an empty platform with six months of work. Never touches a database that has requests. */
export async function seedDemo(password: string) {
  if (await RequestModel.exists({})) {
    throw new Error("This database already has collection requests. Nothing was changed.");
  }
  await seedCatalog();
  const people = await seedPeople(password);
  const [areas, categories, centers] = await Promise.all([
    AreaModel.find({ isActive: true }),
    CategoryModel.find({ isActive: true }),
    CenterModel.find({ isActive: true }),
  ]);

  const random = createRandom(2026);
  const world = { ...people, areas, categories, centers };
  const requests: object[] = [];
  const payments: object[] = [];
  for (let daysAgo = DAYS; daysAgo >= 0; daysAgo -= 1) {
    // The platform grows: about one request every other day at first, more than one a day at the end.
    const today = 1 - daysAgo / DAYS;
    const count = daysAgo <= 10 ? 1 : Number(random.chance(0.35 + today * 0.5)) + Number(random.chance(today * 0.4));
    for (let index = 0; index < count; index += 1) {
      const status = statusFor(daysAgo, random);
      const built = buildRequest(world, random, { requestNumber: await nextRequestNumber(), daysAgo, status });
      requests.push(built.request);
      if (built.payment) payments.push(built.payment);
    }
  }

  // Both lists or neither, so a failed run can simply be started again.
  await mongoose.connection.transaction(async (session) => {
    await RequestModel.insertMany(requests, { session });
    await PaymentModel.insertMany(payments, { session });
  });
  return { requests: requests.length, payments: payments.length };
}
