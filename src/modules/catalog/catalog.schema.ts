import { z } from "zod";
import { amount, idSchema, imageSchema, optionalText, text } from "../../lib/fields.js";
import { STREAM_COLORS } from "./category.model.js";

// No defaults here: Zod would also apply them to an edit that leaves the field out. The models hold them.

export const categorySchema = z.strictObject({
  name: text(2, 40),
  description: text(10, 300),
  image: imageSchema,
  acceptedExamples: z.array(text(1, 40)).max(12, "Use 12 examples or fewer").optional(),
  pricePerKg: amount(0.5, 10_000),
  streamColor: z.enum(STREAM_COLORS).optional(),
  isActive: z.boolean().optional(),
});

export const areaSchema = z.strictObject({
  name: text(2, 60),
  city: text(2, 60),
  description: optionalText(200),
  isActive: z.boolean().optional(),
});

export const centerSchema = z.strictObject({
  name: text(2, 80),
  address: text(5, 200),
  acceptedCategories: z.array(idSchema).max(50).optional(),
  isActive: z.boolean().optional(),
});
