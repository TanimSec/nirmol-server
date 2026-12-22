import type { Types } from "mongoose";
import type { z } from "zod";
import { dayInDhaka } from "../../lib/dates.js";
import { badRequest, conflict, notFound } from "../../lib/api-error.js";
import { addAmounts, calculateFee, sameAmount } from "../../lib/money.js";
import { CenterModel } from "../catalog/center.model.js";
import { FEE_LIMITS } from "./request.constants.js";
import type { collectSchema, recycleSchema } from "./request.schema.js";
import { assertAllowed, findRequest, transition } from "./transition.js";

/** An actual weight this far from the estimate needs an explanation. */
const NOTE_NEEDED_ABOVE = 0.5;

/** Saves the weighed amounts. The fee uses the prices saved on the request, never the current ones. */
export async function recordCollection(
  id: string,
  operatorId: Types.ObjectId,
  input: z.infer<typeof collectSchema>,
) {
  const scope = { "operator.id": operatorId };
  const request = await findRequest(id, scope);
  assertAllowed(request, "collect");

  if (input.date < dayInDhaka(request.createdAt)) {
    throw badRequest("The collection date is before the request was made.", {
      date: "This is before the request was made",
    });
  }

  const weights = new Map(input.items.map((item) => [item.id, item.actualKg]));
  const lines = request.items.map((item) => ({ item, kg: weights.get(String(item._id)) }));
  if (weights.size !== lines.length || lines.some((line) => line.kg === undefined)) {
    throw badRequest("Record a weight for every category in the request, and no others.");
  }
  const weighed = lines.map(({ item, kg = 0 }) => ({ item, kg }));

  if (addAmounts(...weighed.map((line) => line.kg)) === 0) {
    throw badRequest("At least one weight must be above zero.");
  }
  const farOff = weighed.filter(
    ({ item, kg }) => Math.abs(kg - item.estimatedKg) > item.estimatedKg * NOTE_NEEDED_ABOVE,
  );
  if (farOff.length > 0 && !input.notes) {
    const names = farOff.map(({ item }) => item.name).join(", ");
    throw badRequest(`Add a note: the weight of ${names} is very different from the estimate.`, {
      notes: "Explain the difference from the estimate",
    });
  }

  const finalFee = calculateFee(weighed.map(({ item, kg }) => ({ kg, pricePerKg: item.unitPrice })));
  if (finalFee < FEE_LIMITS.min || finalFee > FEE_LIMITS.max) {
    throw badRequest(
      `The final fee would be ৳${finalFee}. It must be between ৳${FEE_LIMITS.min} and ৳${FEE_LIMITS.max} to be payable online.`,
    );
  }

  return transition({
    id,
    scope,
    action: "collect",
    byRole: "OPERATOR",
    set: {
      ...Object.fromEntries(weighed.map(({ kg }, index) => [`items.${index}.actualKg`, kg])),
      collected: { date: input.date, proofImage: input.proofImage, notes: input.notes },
      finalFee,
    },
  });
}

/** Can be repeated until the request is completed, so a typing mistake can be corrected. */
export async function recordRecycling(
  id: string,
  itemId: string,
  operatorId: Types.ObjectId,
  input: z.infer<typeof recycleSchema>,
) {
  const scope = { "operator.id": operatorId };
  const request = await findRequest(id, scope);
  assertAllowed(request, "recycle");

  const index = request.items.findIndex((item) => String(item._id) === itemId);
  const item = request.items[index];
  if (!item) throw notFound("Waste category");

  const sum = addAmounts(input.recyclableKg, input.nonRecyclableKg);
  if (!sameAmount(sum, item.actualKg ?? 0)) {
    throw badRequest(
      `Recyclable and non-recyclable weight must add up to ${item.actualKg} kg. They add up to ${sum} kg.`,
      { recyclableKg: `Must add up to ${item.actualKg} kg` },
    );
  }

  const center = input.center ? await CenterModel.findOne({ _id: input.center, isActive: true }) : null;
  if (input.center && !center) {
    throw badRequest("Choose an active recycling center", { center: "Choose an active recycling center" });
  }
  if (center?.acceptedCategories.length && !center.acceptedCategories.some((c) => c.equals(item.category))) {
    throw badRequest(`${center.name} does not accept ${item.name}.`, { center: `Does not accept ${item.name}` });
  }

  return transition({
    id,
    scope,
    action: "recycle",
    byRole: "OPERATOR",
    set: {
      [`items.${index}.recycling`]: {
        status: "PROCESSED",
        recyclableKg: input.recyclableKg,
        nonRecyclableKg: input.nonRecyclableKg,
        ...(center && { center: { id: center._id, name: center.name } }),
        notes: input.notes,
        processedAt: new Date(),
      },
    },
  });
}

export async function completeRequest(id: string, operatorId: Types.ObjectId) {
  const scope = { "operator.id": operatorId };
  const request = await findRequest(id, scope);
  assertAllowed(request, "complete");
  const waiting = request.items.filter((item) => item.recycling?.status !== "PROCESSED");
  if (waiting.length > 0) {
    throw conflict(`Process ${waiting.map((item) => item.name).join(", ")} first.`);
  }
  return transition({
    id,
    scope,
    action: "complete",
    byRole: "OPERATOR",
    only: { items: { $not: { $elemMatch: { "recycling.status": { $ne: "PROCESSED" } } } } },
  });
}
