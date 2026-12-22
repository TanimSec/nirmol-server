import { model, Schema } from "mongoose";
import { jsonOptions } from "../../lib/schema-options.js";

const centerSchema = new Schema(
  {
    name: { type: String, required: true },
    address: { type: String, required: true },
    /** Empty means the center takes every category. */
    acceptedCategories: { type: [{ type: Schema.Types.ObjectId, ref: "Category" }], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, ...jsonOptions },
);
centerSchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const CenterModel = model("RecyclingCenter", centerSchema);
