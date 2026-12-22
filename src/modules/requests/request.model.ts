import { model, Schema } from "mongoose";
import { ROLES } from "../../config/roles.js";
import { TIME_SLOTS } from "../../lib/dates.js";
import { jsonOptions } from "../../lib/schema-options.js";
import { STREAM_COLORS } from "../catalog/category.model.js";
import { PAYMENT_STATUSES, PROCESSING_STATUSES, REQUEST_STATUSES } from "./request.constants.js";

/** People, areas, names and prices are copied in, so later edits never change an old request. */
const personSchema = new Schema(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
  },
  { _id: false, id: false },
);

const recyclingSchema = new Schema(
  {
    status: { type: String, enum: PROCESSING_STATUSES, default: "PENDING" },
    recyclableKg: Number,
    nonRecyclableKg: Number,
    center: { id: Schema.Types.ObjectId, name: String },
    notes: String,
    processedAt: Date,
  },
  { _id: false, id: false },
);

const itemSchema = new Schema(
  {
    category: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    categoryImage: { type: String, required: true },
    streamColor: { type: String, enum: STREAM_COLORS, required: true },
    unitPrice: { type: Number, required: true },
    estimatedKg: { type: Number, required: true },
    description: String,
    wasteImage: String,
    actualKg: Number,
    recycling: { type: recyclingSchema, default: () => ({}) },
  },
  jsonOptions,
);

const historySchema = new Schema(
  {
    status: { type: String, enum: REQUEST_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    byRole: { type: String, enum: [...ROLES, "SYSTEM"], required: true },
    note: String,
  },
  { _id: false, id: false },
);

const requestSchema = new Schema(
  {
    requestNumber: { type: String, required: true, unique: true },
    customer: { type: personSchema, required: true },
    operator: personSchema,
    items: { type: [itemSchema], required: true },
    pickup: {
      address: { type: String, required: true },
      area: {
        id: { type: Schema.Types.ObjectId, required: true },
        name: { type: String, required: true },
        city: { type: String, required: true },
      },
      preferredDate: { type: String, required: true },
      preferredSlot: { type: String, enum: TIME_SLOTS, required: true },
      instructions: String,
    },
    schedule: { type: new Schema({ date: String, slot: String }, { _id: false, id: false }) },
    collected: {
      type: new Schema({ date: String, proofImage: String, notes: String }, { _id: false, id: false }),
    },
    estimatedFee: { type: Number, required: true },
    finalFee: Number,
    status: { type: String, enum: REQUEST_STATUSES, default: "REQUESTED" },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: "UNPAID" },
    rejectionReason: String,
    statusHistory: { type: [historySchema], default: [] },
  },
  { timestamps: true, ...jsonOptions },
);

requestSchema.index({ "customer.id": 1, createdAt: -1 });
requestSchema.index({ "operator.id": 1, createdAt: -1 });
requestSchema.index({ status: 1, createdAt: -1 });

export const RequestModel = model("Request", requestSchema);
export type RequestDoc = InstanceType<typeof RequestModel>;
