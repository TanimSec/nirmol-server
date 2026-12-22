import { Router, type Request } from "express";
import { notFound } from "../../lib/api-error.js";
import { findPage, listSchema, sendPage } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { currentUser } from "../../middleware/auth.js";
import { PaymentModel } from "./payment.model.js";
import { toPayment } from "./payment.view.js";
import { settlePayment } from "./settle.js";
import { startPayment } from "./start-payment.js";

/** Mounted under /api/customer, which already requires a customer. */
export const customerPaymentRoutes = Router();

const listQuery = listSchema(["createdAt", "amount"], "-createdAt");

async function findOwn(req: Request<{ id: string }>) {
  const payment = await PaymentModel.findOne({ _id: req.params.id, customerId: currentUser(req)._id });
  if (!payment) throw notFound("Payment");
  return payment;
}

customerPaymentRoutes.get("/payments", async (req, res) => {
  const page = listQuery.parse(req.query);
  const { items, meta } = await findPage(PaymentModel, { customerId: currentUser(req)._id }, page);
  sendPage(res, { items: items.map(toPayment), meta });
});

customerPaymentRoutes.get("/payments/:id", async (req, res) => {
  sendData(res, toPayment(await findOwn(req)));
});

/** Asks the gateway again, for when the customer paid but the browser never came back. */
customerPaymentRoutes.post("/payments/:id/check", async (req, res) => {
  const payment = await findOwn(req);
  sendData(res, toPayment((await settlePayment(payment.tranId)) ?? payment));
});

customerPaymentRoutes.post("/requests/:id/pay", async (req, res) => {
  sendData(res, { gatewayUrl: await startPayment(req.params.id, currentUser(req)._id) });
});
