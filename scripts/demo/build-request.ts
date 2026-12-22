import { Types } from "mongoose";
import { dayInDhaka, daysFromToday, TIME_SLOTS } from "../../src/lib/dates.js";
import { addAmounts, calculateFee } from "../../src/lib/money.js";
import type { AreaModel } from "../../src/modules/catalog/area.model.js";
import type { CategoryModel } from "../../src/modules/catalog/category.model.js";
import type { CenterModel } from "../../src/modules/catalog/center.model.js";
import type { RequestStatus } from "../../src/modules/requests/request.constants.js";
import type { UserDoc } from "../../src/modules/users/user.model.js";
import type { Random } from "./random.js";

export interface DemoWorld {
  customers: UserDoc[];
  operators: UserDoc[];
  areas: InstanceType<typeof AreaModel>[];
  categories: InstanceType<typeof CategoryModel>[];
  centers: InstanceType<typeof CenterModel>[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const STEPS = ["REQUESTED", "APPROVED", "SCHEDULED", "COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"] as const;
const BY = { REQUESTED: "CUSTOMER", APPROVED: "ADMIN", PAID: "SYSTEM", REJECTED: "ADMIN", CANCELLED: "CUSTOMER" } as const;
/** When each step happened, in hours after the request. */
const HOURS = { REQUESTED: 0, APPROVED: 5, SCHEDULED: 20, COLLECTED: 72, AWAITING_PAYMENT: 74, PAID: 92, COMPLETED: 140 } as const;

const RECOVERY: Record<string, [number, number]> = {
  paper: [0.86, 0.97], metal: [0.92, 0.99], glass: [0.88, 0.98],
  plastic: [0.7, 0.9], ewaste: [0.55, 0.78], organic: [0.8, 0.94],
};
const METHODS = ["BKASH-BKash", "NAGAD-Nagad", "VISA-Dutch Bangla", "MASTER-City Bank"];
const NOTES = ["Ring the bell at the gate, please.", "The bags are with the guard.", "Call when you reach the building."];

const round = (kg: number) => Math.round(kg * 10) / 10;
const person = ({ _id, name, email, phone }: UserDoc) => ({ id: _id, name, email, phone: phone ?? "" });

/** One request with everything that must be true at its status, and its payment if it is paid. */
export function buildRequest(
  world: DemoWorld,
  random: Random,
  { requestNumber, daysAgo, status }: { requestNumber: string; daysAgo: number; status: RequestStatus },
) {
  const createdAt = new Date(Date.now() - daysAgo * DAY - random.between(1, 8) * HOUR);
  const at = (step: keyof typeof HOURS) => new Date(Math.min(createdAt.getTime() + HOURS[step] * HOUR, Date.now()));

  const stopped = status === "REJECTED" || status === "CANCELLED";
  const reach = stopped ? 0 : STEPS.indexOf(status as (typeof STEPS)[number]);
  const has = (step: (typeof STEPS)[number]) => reach >= STEPS.indexOf(step);

  const area = random.pick(world.areas);
  const slot = random.pick(TIME_SLOTS);
  const collectedOn = dayInDhaka(at("COLLECTED"));
  const pickupDay = has("COLLECTED") || stopped ? collectedOn : daysFromToday(random.whole(1, 3));

  const wanted = random.whole(1, 3);
  const chosen = new Set(Array.from({ length: wanted }, () => random.pick(world.categories)));
  const items = [...chosen].map((category) => {
    const estimatedKg = round(random.between(3, category.streamColor === "ewaste" ? 8 : 22));
    const actualKg = round(estimatedKg * random.between(0.82, 1.18));
    const [low, high] = RECOVERY[category.streamColor] ?? [0.7, 0.9];
    const recyclableKg = round(actualKg * random.between(low, high));
    const center = random.pick(
      world.centers.filter((found) => found.acceptedCategories.some((id) => id.equals(category._id))),
    );
    return {
      category: category._id,
      name: category.name,
      categoryImage: category.image,
      streamColor: category.streamColor,
      unitPrice: category.pricePerKg,
      estimatedKg,
      ...(has("COLLECTED") && { actualKg }),
      ...(has("COMPLETED") && {
        recycling: {
          status: "PROCESSED",
          recyclableKg,
          nonRecyclableKg: addAmounts(actualKg, -recyclableKg),
          center: center && { id: center._id, name: center.name },
          processedAt: at("COMPLETED"),
        },
      }),
    };
  });

  const feeFor = (kg: (item: (typeof items)[number]) => number) =>
    calculateFee(items.map((item) => ({ kg: kg(item), pricePerKg: item.unitPrice })));
  const finalFee = has("COLLECTED") ? feeFor((item) => item.actualKg ?? 0) : undefined;

  const operator = random.pickMostlyFirst(world.operators);
  const customer = random.pickMostlyFirst(world.customers);
  const reason = status === "REJECTED" ? "The pickup address is outside our collection route." : undefined;
  const steps = stopped ? (["REQUESTED", status] as const) : STEPS.slice(0, reach + 1);

  const request = {
    _id: new Types.ObjectId(),
    requestNumber,
    customer: person(customer),
    ...(has("APPROVED") && { operator: person(operator) }),
    items,
    pickup: {
      address: `House ${random.whole(1, 90)}, Road ${random.whole(1, 20)}, ${area.name}`,
      area: { id: area._id, name: area.name, city: area.city },
      preferredDate: pickupDay,
      preferredSlot: slot,
      ...(random.chance(0.3) && { instructions: random.pick(NOTES) }),
    },
    ...(has("SCHEDULED") && { schedule: { date: pickupDay, slot } }),
    ...(has("COLLECTED") && { collected: { date: collectedOn } }),
    estimatedFee: feeFor((item) => item.estimatedKg),
    finalFee,
    status,
    paymentStatus: has("PAID") ? "PAID" : "UNPAID",
    rejectionReason: reason,
    statusHistory: steps.map((step) => ({
      status: step,
      at: at(step in HOURS ? (step as keyof typeof HOURS) : "APPROVED"),
      byRole: step in BY ? BY[step as keyof typeof BY] : "OPERATOR",
      note: step === "REJECTED" ? reason : undefined,
    })),
    createdAt,
  };

  const payment = has("PAID") && {
    // The prefix keeps demo payments apart from real gateway payments.
    tranId: `SEED-${requestNumber}`,
    requestId: request._id,
    requestNumber,
    customerId: customer._id,
    amount: finalFee,
    status: "PAID",
    method: random.pick(METHODS),
    paidAt: at("PAID"),
    createdAt: at("PAID"),
  };
  return { request, payment };
}
