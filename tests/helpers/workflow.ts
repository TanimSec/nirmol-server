import { daysFromToday, today } from "../../src/lib/dates.js";
import { RequestModel, type RequestDoc } from "../../src/modules/requests/request.model.js";
import { signedIn } from "./app.js";
import { makeArea, makeCategory } from "./fixtures.js";

/** One of each role, two categories priced 15 and 12, and one area. */
export async function makeWorld() {
  const [admin, operator, customer] = await Promise.all([
    signedIn("ADMIN"),
    signedIn("OPERATOR"),
    signedIn("CUSTOMER"),
  ]);
  const plastic = await makeCategory({ pricePerKg: 15 });
  const paper = await makeCategory({ pricePerKg: 12 });
  const area = await makeArea();
  return { admin, operator, customer, plastic, paper, area };
}
export type World = Awaited<ReturnType<typeof makeWorld>>;

export const requestBody = (world: World) => ({
  items: [
    { category: world.plastic.id, estimatedKg: 10 },
    { category: world.paper.id, estimatedKg: 15 },
  ],
  pickup: {
    address: "House 12, Road 5, Dhanmondi",
    area: world.area.id,
    preferredDate: daysFromToday(2),
    preferredSlot: "10:00-12:00",
  },
});

const steps = ["REQUESTED", "APPROVED", "SCHEDULED", "COLLECTED", "AWAITING_PAYMENT", "PAID"] as const;
export type Stage = (typeof steps)[number];

/** Drives a new request through the real API up to a stage. Only PAID is set directly. */
export async function requestAt(world: World, stage: Stage): Promise<RequestDoc> {
  const { admin, operator, customer } = world;
  const created = await customer.send("post", "/api/customer/requests").send(requestBody(world));
  const id = created.body.data.id as string;
  const items = created.body.data.items as { id: string }[];
  const reach = steps.indexOf(stage);
  const path = `/api/operator/requests/${id}`;

  if (reach >= 1) await admin.send("patch", `/api/admin/requests/${id}/approve`).send({ operator: operator.id });
  if (reach >= 2) await operator.send("patch", `${path}/schedule`).send({ date: daysFromToday(1), slot: "08:00-10:00" });
  if (reach >= 3) {
    await operator.send("patch", `${path}/collect`).send({
      date: today(),
      items: [{ id: items[0]!.id, actualKg: 9.5 }, { id: items[1]!.id, actualKg: 14 }],
    });
  }
  if (reach >= 4) await operator.send("patch", `${path}/confirm-fee`);
  if (reach >= 5) await RequestModel.updateOne({ _id: id }, { status: "PAID", paymentStatus: "PAID" });

  const request = await RequestModel.findById(id);
  if (request?.status !== stage) throw new Error(`Expected ${stage}, got ${request?.status}`);
  return request;
}
