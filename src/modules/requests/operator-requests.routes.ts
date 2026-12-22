import { Router, type Request } from "express";
import { findPage, sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { currentUser } from "../../middleware/auth.js";
import { CenterModel } from "../catalog/center.model.js";
import { notify } from "../notifications/notify.js";
import { completeRequest, recordCollection, recordRecycling } from "./operator.service.js";
import { RequestModel } from "./request.model.js";
import { collectSchema, parseRequestList, recycleSchema, scheduleSchema } from "./request.schema.js";
import { findRequest, transition } from "./transition.js";

/** Mounted under /api/operator, which already requires an operator. */
export const operatorRequestRoutes = Router();

const assigned = (req: Request) => ({ "operator.id": currentUser(req)._id });

operatorRequestRoutes.get("/centers", async (_req, res) => {
  sendData(res, await CenterModel.find({ isActive: true }).sort("name"));
});

operatorRequestRoutes.get("/requests", async (req, res) => {
  const { filter, page } = parseRequestList(req.query);
  sendPage(res, await findPage(RequestModel, { $and: [assigned(req), filter] }, page));
});

operatorRequestRoutes.get("/requests/:id", async (req, res) => {
  sendData(res, await findRequest(req.params.id, assigned(req)));
});

operatorRequestRoutes.patch("/requests/:id/schedule", async (req, res) => {
  const schedule = scheduleSchema.parse(req.body);
  const request = await transition({
    id: req.params.id,
    scope: assigned(req),
    action: "schedule",
    byRole: "OPERATOR",
    set: { schedule },
    note: `${schedule.date}, ${schedule.slot}`,
  });
  await notify(
    request,
    ["CUSTOMER"],
    "Pickup scheduled",
    `${request.requestNumber} will be collected on ${schedule.date}, ${schedule.slot}.`,
  );
  sendData(res, request, "Pickup scheduled");
});

operatorRequestRoutes.patch("/requests/:id/collect", async (req, res) => {
  const input = collectSchema.parse(req.body);
  const request = await recordCollection(req.params.id, currentUser(req)._id, input);
  await notify(
    request,
    ["CUSTOMER"],
    "Waste collected",
    `We weighed ${request.requestNumber}. The fee comes to ৳${request.finalFee}.`,
  );
  sendData(res, request, "Collection recorded");
});

operatorRequestRoutes.patch("/requests/:id/confirm-fee", async (req, res) => {
  const request = await transition({
    id: req.params.id,
    scope: assigned(req),
    action: "confirmFee",
    byRole: "OPERATOR",
  });
  await notify(
    request,
    ["CUSTOMER"],
    "Payment due",
    `The final fee for ${request.requestNumber} is ৳${request.finalFee}.`,
  );
  sendData(res, request, "Final fee confirmed");
});

operatorRequestRoutes.patch("/requests/:id/items/:itemId/recycling", async (req, res) => {
  const { id, itemId } = req.params;
  const input = recycleSchema.parse(req.body);
  sendData(res, await recordRecycling(id, itemId, currentUser(req)._id, input), "Recycling recorded");
});

operatorRequestRoutes.patch("/requests/:id/complete", async (req, res) => {
  const request = await completeRequest(req.params.id, currentUser(req)._id);
  await notify(
    request,
    ["CUSTOMER", "ADMINS"],
    "Recycling completed",
    `${request.requestNumber} is fully processed. The recycling record is ready.`,
  );
  sendData(res, request, "Request completed");
});
