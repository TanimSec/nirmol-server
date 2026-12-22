import { z } from "zod";
import { imageSchema } from "../../lib/fields.js";

/** Bangladeshi mobile number, saved as +8801XXXXXXXXX however it was typed. */
export const phoneSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^(?:\+?88)?01[3-9]\d{8}$/, "Enter a valid Bangladeshi mobile number"))
  .transform((value) => `+88${value.slice(-11)}`);

export const nameSchema = z
  .string()
  .trim()
  .min(2, "Enter at least 2 characters")
  .max(80, "Use 80 characters or fewer");

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email"));

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(128, "Use 128 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/\d/, "Include at least one number");

/** Strict, so a request that tries to send role or status is refused instead of ignored. */
export const updateProfileSchema = z
  .strictObject({ name: nameSchema, phone: phoneSchema, image: imageSchema.nullable() })
  .partial();
