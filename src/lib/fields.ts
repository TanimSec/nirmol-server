import { z } from "zod";
import { env } from "../config/env.js";

const twoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

export const amount = (min: number, max: number) =>
  z
    .number("Enter a number")
    .min(min, `Must be at least ${min}`)
    .max(max, `Must be ${max} or less`)
    .refine(twoDecimals, "Use at most two decimals");

export const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, min === 1 ? "This field is required" : `Enter at least ${min} characters`)
    .max(max, `Use ${max} characters or fewer`);

export const optionalText = (max: number) => text(0, max).optional();

export const idSchema = z.string().regex(/^[a-f\d]{24}$/i, "That ID is not valid");

const uploaded = new RegExp(
  `^https://res\\.cloudinary\\.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/v\\d+/nirmol/[\\w/-]+\\.(jpg|png|webp)$`,
);

/** Only files this app uploaded, or the sample pictures the website ships in /images. No "..", which could leave our folder. */
export const imageSchema = z
  .string()
  .max(500)
  .refine(
    (value) =>
      uploaded.test(value) || /^\/images\/[\w-]+\.(jpg|png|webp)$/.test(value),
    "Upload an image first",
  );
