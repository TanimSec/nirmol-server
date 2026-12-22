import { z } from "zod";
import { daysFromToday, daySchema, endOfDay, startOfDay, timeSlotSchema, today } from "../../lib/dates.js";
import { amount, idSchema, imageSchema, optionalText, text } from "../../lib/fields.js";
import { contains, listSchema } from "../../lib/listing.js";
import { PAYMENT_STATUSES, REQUEST_STATUSES } from "./request.constants.js";

const unique = (values: string[]) => new Set(values).size === values.length;
const kg = (min: number) => amount(min, 10_000);

/** Prices and fees are not accepted from the client. A body that contains them is refused. */
export const createRequestSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        category: idSchema,
        estimatedKg: kg(0.1),
        description: optionalText(300),
        wasteImage: imageSchema.optional(),
      }),
    )
    .min(1, "Choose at least one waste category")
    .max(20, "Choose 20 categories or fewer")
    .refine((items) => unique(items.map((item) => item.category)), "Add each category only once"),
  pickup: z.strictObject({
    address: text(8, 300),
    area: idSchema,
    preferredDate: daySchema
      .refine((day) => day >= daysFromToday(1), "Choose tomorrow or a later date")
      .refine((day) => day <= daysFromToday(60), "Choose a date within the next 60 days"),
    preferredSlot: timeSlotSchema,
    instructions: optionalText(500),
  }),
});

export const assignSchema = z.strictObject({ operator: idSchema });

export const rejectSchema = z.strictObject({ reason: text(5, 300) });

export const cancelSchema = z.strictObject({ reason: optionalText(300) });

export const scheduleSchema = z.strictObject({
  date: daySchema
    .refine((day) => day >= today(), "Choose today or a later date")
    .refine((day) => day <= daysFromToday(60), "Choose a date within the next 60 days"),
  slot: timeSlotSchema,
});

export const collectSchema = z.strictObject({
  items: z
    .array(z.strictObject({ id: idSchema, actualKg: kg(0) }))
    .refine((items) => unique(items.map((item) => item.id)), "Record each category only once"),
  date: daySchema.refine((day) => day <= today(), "The collection date cannot be in the future"),
  proofImage: imageSchema.optional(),
  notes: optionalText(500),
});

export const recycleSchema = z.strictObject({
  recyclableKg: kg(0),
  nonRecyclableKg: kg(0),
  center: idSchema.nullish(),
  notes: optionalText(500),
});

const listQuery = listSchema(["createdAt", "pickup.preferredDate", "estimatedFee", "finalFee"], "-createdAt")
  .extend({
    status: z.enum(REQUEST_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    area: idSchema.optional(),
    category: idSchema.optional(),
    operator: idSchema.optional(),
    from: daySchema.optional(),
    to: daySchema.optional(),
  });

/** Turns the address bar of a request list into a database filter and page. */
export function parseRequestList(query: unknown) {
  const { q, status, paymentStatus, area, category, operator, from, to, ...page } = listQuery.parse(query);
  const filter = {
    ...(q && { $or: [{ requestNumber: contains(q) }, { "customer.name": contains(q) }] }),
    ...(status && { status }),
    ...(paymentStatus && { paymentStatus }),
    ...(area && { "pickup.area.id": area }),
    ...(category && { "items.category": category }),
    ...(operator && { "operator.id": operator }),
    ...((from || to) && {
      createdAt: { ...(from && { $gte: startOfDay(from) }), ...(to && { $lte: endOfDay(to) }) },
    }),
  };
  return { filter, page };
}
