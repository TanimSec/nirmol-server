import { model, Schema } from "mongoose";
import { today } from "../../lib/dates.js";

const CounterModel = model("Counter", new Schema({ _id: String, value: Number }, { versionKey: false }));

/** NRM-2026-000123. The database adds one atomically, so two requests never share a number. */
export async function nextRequestNumber() {
  const year = today().slice(0, 4);
  const counter = await CounterModel.findByIdAndUpdate(
    `request-${year}`,
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  return `NRM-${year}-${String(counter.value).padStart(6, "0")}`;
}
