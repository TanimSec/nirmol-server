import { Router } from "express";
import { sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { operatorSummary } from "../stats/summaries.js";
import { createStaffAccount } from "../users/staff.service.js";
import { toPublicUser } from "../users/user.model.js";
import { createOperatorSchema, listOperatorsSchema, updateOperatorSchema } from "./operator.schema.js";
import { deleteOperator, findOperator, listOperators, updateOperator } from "./operator.service.js";

/** Mounted under /api/admin, which already requires an admin. */
export const adminOperatorRoutes = Router();

adminOperatorRoutes.get("/", async (req, res) => {
  sendPage(res, await listOperators(listOperatorsSchema.parse(req.query)));
});

adminOperatorRoutes.get("/:id", async (req, res) => {
  const operator = await findOperator(req.params.id);
  sendData(res, { ...toPublicUser(operator), stats: await operatorSummary(operator._id) });
});

adminOperatorRoutes.post("/", async (req, res) => {
  const operator = await createStaffAccount({
    ...createOperatorSchema.parse(req.body),
    role: "OPERATOR",
    mustChangePassword: true,
  });
  sendData(res, toPublicUser(operator), "Operator account created", 201);
});

adminOperatorRoutes.patch("/:id", async (req, res) => {
  const operator = await updateOperator(req.params.id, updateOperatorSchema.parse(req.body));
  sendData(res, operator, "Operator updated");
});

adminOperatorRoutes.delete("/:id", async (req, res) => {
  await deleteOperator(req.params.id);
  sendData(res, null, "Operator deleted");
});
