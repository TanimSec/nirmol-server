import { model, Schema } from "mongoose";
import { jsonOptions } from "../../lib/schema-options.js";

const areaSchema = new Schema(
  {
    name: { type: String, required: true },
    city: { type: String, required: true },
    description: { type: String, default: "" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, ...jsonOptions },
);
areaSchema.index({ name: 1, city: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const AreaModel = model("Area", areaSchema);
