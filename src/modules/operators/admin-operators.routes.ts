import { Router } from "express";
import { sendData } from "../../lib/respond.js";
import { createStaffAccount } from "../users/staff.service.js";
import { toPublicUser } from "../users/user.model.js";
import { createOperatorSchema } from "./operator.schema.js";

/** Mounted under /api/admin, which already requires an admin. */
export const adminOperatorRoutes = Router();

adminOperatorRoutes.post("/", async (req, res) => {
  const operator = await createStaffAccount({
    ...createOperatorSchema.parse(req.body),
    role: "OPERATOR",
    mustChangePassword: true,
  });
  sendData(res, toPublicUser(operator), "Operator account created", 201);
});
