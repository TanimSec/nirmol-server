import { Router } from "express";
import { sendData } from "../../lib/respond.js";
import { findRequest } from "../requests/transition.js";
import { PaymentModel } from "./payment.model.js";
import { toPayment } from "./payment.view.js";
import { rejectHeldPayment } from "./settle.js";

/** Mounted under /api/admin, which already requires an admin. */
export const adminPaymentRoutes = Router();

adminPaymentRoutes.get("/requests/:id/payments", async (req, res) => {
  const request = await findRequest(req.params.id, {});
  const payments = await PaymentModel.find({ requestId: request._id }).sort("-createdAt");
  sendData(res, payments.map(toPayment));
});

adminPaymentRoutes.patch("/payments/:id/reject", async (req, res) => {
  const payment = await rejectHeldPayment(req.params.id);
  const message = payment.status === "PAID" ? "SSLCommerz approved this payment" : "Payment rejected";
  sendData(res, toPayment(payment), message);
});
