import { model, Schema } from "mongoose";
import { jsonOptions } from "../../lib/schema-options.js";

/** The palette in nirmol-client. An admin picks one, so a new category fits the design. */
export const STREAM_COLORS = ["paper", "metal", "glass", "plastic", "ewaste", "organic", "other"] as const;

const categorySchema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    image: { type: String, required: true },
    acceptedExamples: { type: [String], default: [] },
    pricePerKg: { type: Number, required: true },
    streamColor: { type: String, enum: STREAM_COLORS, default: "other" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, ...jsonOptions },
);
// Strength 2 ignores case, so "Paper" and "paper" cannot both exist.
categorySchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const CategoryModel = model("Category", categorySchema);
