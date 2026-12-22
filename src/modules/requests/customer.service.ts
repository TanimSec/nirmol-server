import type { z } from "zod";
import { badRequest } from "../../lib/api-error.js";
import { addAmounts, calculateFee } from "../../lib/money.js";
import { AreaModel } from "../catalog/area.model.js";
import { CategoryModel } from "../catalog/category.model.js";
import { notify } from "../notifications/notify.js";
import type { UserDoc } from "../users/user.model.js";
import { nextRequestNumber } from "./request-number.js";
import { FEE_LIMITS } from "./request.constants.js";
import { RequestModel } from "./request.model.js";
import type { createRequestSchema } from "./request.schema.js";

const MIN_TOTAL_KG = 1;

export async function createRequest(customer: UserDoc, input: z.infer<typeof createRequestSchema>) {
  if (!customer.phone) throw badRequest("Add your phone number to your profile first.");

  const [area, categories] = await Promise.all([
    AreaModel.findOne({ _id: input.pickup.area, isActive: true }),
    CategoryModel.find({ _id: { $in: input.items.map((item) => item.category) }, isActive: true }),
  ]);
  if (!area) throw badRequest("Choose an active service area", { "pickup.area": "Choose an active service area" });

  const items = input.items.map((item) => {
    const category = categories.find((found) => found.id === item.category);
    if (!category) throw badRequest("One of the categories is no longer available. Choose again.");
    return {
      ...item,
      name: category.name,
      categoryImage: category.image,
      streamColor: category.streamColor,
      unitPrice: category.pricePerKg,
    };
  });

  if (addAmounts(...items.map((item) => item.estimatedKg)) < MIN_TOTAL_KG) {
    throw badRequest(`A pickup needs at least ${MIN_TOTAL_KG} kg in total.`);
  }
  const estimatedFee = calculateFee(
    items.map((item) => ({ kg: item.estimatedKg, pricePerKg: item.unitPrice })),
  );
  if (estimatedFee < FEE_LIMITS.min || estimatedFee > FEE_LIMITS.max) {
    throw badRequest(`The estimated fee must be between ৳${FEE_LIMITS.min} and ৳${FEE_LIMITS.max}.`);
  }

  const request = await RequestModel.create({
    requestNumber: await nextRequestNumber(),
    customer: { id: customer._id, name: customer.name, email: customer.email, phone: customer.phone },
    items,
    pickup: { ...input.pickup, area: { id: area._id, name: area.name, city: area.city } },
    estimatedFee,
    statusHistory: [{ status: "REQUESTED", byRole: "CUSTOMER" }],
  });
  await notify(
    request,
    ["ADMINS"],
    "New collection request",
    `${customer.name} sent ${request.requestNumber} for ${area.name}.`,
  );
  return request;
}
