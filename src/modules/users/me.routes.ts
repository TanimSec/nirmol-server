import { Router } from "express";
import { sendData } from "../../lib/respond.js";
import { currentUser, requireAuth } from "../../middleware/auth.js";
import { toPublicUser } from "./user.model.js";
import { updateProfileSchema } from "./user.schema.js";

export const meRoutes = Router();

meRoutes.use(requireAuth);

meRoutes.get("/", (req, res) => {
  sendData(res, toPublicUser(currentUser(req)));
});

meRoutes.patch("/", async (req, res) => {
  const user = currentUser(req);
  user.set(updateProfileSchema.parse(req.body));
  await user.save();
  sendData(res, toPublicUser(user), "Profile updated");
});
