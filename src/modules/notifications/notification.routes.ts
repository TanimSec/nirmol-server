import { Router } from "express";
import { notFound } from "../../lib/api-error.js";
import { findPage, listSchema, sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { currentUser, requireAuth } from "../../middleware/auth.js";
import { NotificationModel } from "./notification.model.js";

export const notificationRoutes = Router();

notificationRoutes.use(requireAuth);

const listQuery = listSchema(["createdAt"], "-createdAt");

notificationRoutes.get("/", async (req, res) => {
  const userId = currentUser(req)._id;
  const [page, unread] = await Promise.all([
    findPage(NotificationModel, { userId }, listQuery.parse(req.query)),
    NotificationModel.countDocuments({ userId, readAt: null }),
  ]);
  sendPage(res, { items: page.items, meta: { ...page.meta, unread } });
});

notificationRoutes.patch("/read-all", async (req, res) => {
  await NotificationModel.updateMany(
    { userId: currentUser(req)._id, readAt: null },
    { readAt: new Date() },
  );
  sendData(res, null, "All notifications marked as read");
});

notificationRoutes.patch("/:id/read", async (req, res) => {
  const notification = await NotificationModel.findOneAndUpdate(
    { _id: req.params.id, userId: currentUser(req)._id },
    { readAt: new Date() },
    { returnDocument: "after" },
  );
  if (!notification) throw notFound("Notification");
  sendData(res, notification);
});
