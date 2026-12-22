import { Router, type Request } from "express";
import { findPage, sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { currentUser } from "../../middleware/auth.js";
import { notify } from "../notifications/notify.js";
import { createRequest } from "./customer.service.js";
import { RequestModel } from "./request.model.js";
import { cancelSchema, createRequestSchema, parseRequestList } from "./request.schema.js";
import { findRequest, transition } from "./transition.js";

/** Mounted under /api/customer, which already requires a customer. */
export const customerRequestRoutes = Router();

const own = (req: Request) => ({ "customer.id": currentUser(req)._id });

customerRequestRoutes.get("/", async (req, res) => {
  const { filter, page } = parseRequestList(req.query);
  sendPage(res, await findPage(RequestModel, { $and: [own(req), filter] }, page));
});

customerRequestRoutes.post("/", async (req, res) => {
  const request = await createRequest(currentUser(req), createRequestSchema.parse(req.body));
  sendData(res, request, `Request ${request.requestNumber} was sent`, 201);
});

customerRequestRoutes.get("/:id", async (req, res) => {
  sendData(res, await findRequest(req.params.id, own(req)));
});

customerRequestRoutes.patch("/:id/cancel", async (req, res) => {
  const { reason } = cancelSchema.parse(req.body ?? {});
  const request = await transition({
    id: req.params.id,
    scope: own(req),
    action: "cancel",
    byRole: "CUSTOMER",
    note: reason,
  });
  await notify(
    request,
    ["ADMINS", "OPERATOR"],
    "Request cancelled",
    `${request.customer.name} cancelled ${request.requestNumber}.`,
  );
  sendData(res, request, "Request cancelled");
});
