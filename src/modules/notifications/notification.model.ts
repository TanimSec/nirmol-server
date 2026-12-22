import { model, Schema } from "mongoose";
import { jsonOptions } from "../../lib/schema-options.js";

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    requestId: Schema.Types.ObjectId,
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, ...jsonOptions },
);
notificationSchema.index({ userId: 1, createdAt: -1 });

export const NotificationModel = model("Notification", notificationSchema);
