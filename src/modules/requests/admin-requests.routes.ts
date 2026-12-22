import { Router } from "express";
import { badRequest, conflict } from "../../lib/api-error.js";
import { findPage, sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { notify } from "../notifications/notify.js";
import { UserModel } from "../users/user.model.js";
import { RequestModel } from "./request.model.js";
import { assignSchema, cancelSchema, parseRequestList, rejectSchema } from "./request.schema.js";
import { findRequest, transition } from "./transition.js";

/** Mounted under /api/admin, which already requires an admin. There is no delete on purpose. */
export const adminRequestRoutes = Router();

async function readOperator(body: unknown) {
  const { operator: id } = assignSchema.parse(body);
  const operator = await UserModel.findOne({ _id: id, role: "OPERATOR", status: "ACTIVE" });
  if (!operator) throw badRequest("Choose an active operator", { operator: "Choose an active operator" });
  const { _id, name, email, phone } = operator;
  return { id: _id, name, email, phone: phone ?? "" };
}

adminRequestRoutes.get("/", async (req, res) => {
  const { filter, page } = parseRequestList(req.query);
  sendPage(res, await findPage(RequestModel, filter, page));
});

adminRequestRoutes.get("/:id", async (req, res) => {
  sendData(res, await findRequest(req.params.id, {}));
});

adminRequestRoutes.patch("/:id/approve", async (req, res) => {
  const operator = await readOperator(req.body);
  const request = await transition({
    id: req.params.id,
    scope: {},
    action: "approve",
    byRole: "ADMIN",
    set: { operator },
  });
  const { requestNumber } = request;
  await Promise.all([
    notify(request, ["CUSTOMER"], "Request approved", `${operator.name} will collect ${requestNumber}.`),
    notify(request, ["OPERATOR"], "New pickup assigned", `${requestNumber} in ${request.pickup?.area?.name}.`),
  ]);
  sendData(res, request, "Request approved");
});

adminRequestRoutes.patch("/:id/reassign", async (req, res) => {
  const operator = await readOperator(req.body);
  const before = await findRequest(req.params.id, {});
  if (before.operator?.id.equals(operator.id)) {
    throw conflict(`${operator.name} already has this request.`);
  }
  const request = await transition({
    id: req.params.id,
    scope: {},
    action: "reassign",
    byRole: "ADMIN",
    set: { operator },
    note: `Reassigned to ${operator.name}`,
  });
  const { requestNumber } = request;
  await Promise.all([
    notify(before, ["OPERATOR"], "Pickup reassigned", `${requestNumber} moved to another operator.`),
    notify(request, ["OPERATOR"], "New pickup assigned", `${requestNumber} in ${request.pickup?.area?.name}.`),
    notify(request, ["CUSTOMER"], "New operator", `${operator.name} will now collect ${requestNumber}.`),
  ]);
  sendData(res, request, "Operator changed");
});

adminRequestRoutes.patch("/:id/reject", async (req, res) => {
  const { reason } = rejectSchema.parse(req.body);
  const request = await transition({
    id: req.params.id,
    scope: {},
    action: "reject",
    byRole: "ADMIN",
    set: { rejectionReason: reason },
    note: reason,
  });
  const title = "Request rejected";
  await Promise.all([
    notify(request, ["CUSTOMER"], title, `${request.requestNumber} was rejected: ${reason}`),
    notify(request, ["OPERATOR"], title, `${request.requestNumber} no longer needs a pickup.`),
  ]);
  sendData(res, request, "Request rejected");
});

adminRequestRoutes.patch("/:id/cancel", async (req, res) => {
  const { reason } = cancelSchema.parse(req.body ?? {});
  const request = await transition({
    id: req.params.id,
    scope: {},
    action: "cancel",
    byRole: "ADMIN",
    note: reason,
  });
  await notify(
    request,
    ["CUSTOMER", "OPERATOR"],
    "Request cancelled",
    `${request.requestNumber} was cancelled by our team.`,
  );
  sendData(res, request, "Request cancelled");
});
