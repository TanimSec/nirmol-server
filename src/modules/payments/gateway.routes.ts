import express, { Router, type Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { PaymentModel } from "./payment.model.js";
import { closePayment, settlePayment } from "./settle.js";
import { hasValidSignature } from "./sslcommerz.js";

/**
 * SSLCommerz sends the customer's browser and its own server here. Anyone can post to these
 * addresses, so nothing in the body is believed: it only says which payment to ask about.
 */
export const gatewayRoutes = Router();

gatewayRoutes.use(express.urlencoded({ extended: false, limit: "50kb" }));

const callbackSchema = z.object({
  tran_id: z.string().min(1).max(60),
  val_id: z.string().max(100).optional(),
});

function toResultPage(res: Response, paymentId?: string) {
  const url = new URL("/dashboard/payments/result", env.CLIENT_URL);
  if (paymentId) url.searchParams.set("payment", paymentId);
  res.redirect(303, url.href);
}

/** The page the customer lands on reads the saved status and can check again after an error here. */
const returning =
  (handle: (body: z.infer<typeof callbackSchema>) => ReturnType<typeof settlePayment>) =>
  async (req: express.Request, res: Response) => {
    const body = callbackSchema.safeParse(req.body);
    if (!body.success) return toResultPage(res);
    try {
      toResultPage(res, (await handle(body.data))?.id as string | undefined);
    } catch (error) {
      console.error(`Callback failed for ${body.data.tran_id}`, error);
      const payment = await PaymentModel.findOne({ tranId: body.data.tran_id });
      toResultPage(res, payment?.id as string | undefined);
    }
  };

gatewayRoutes.post("/success", returning(({ tran_id, val_id }) => settlePayment(tran_id, val_id)));
gatewayRoutes.post("/fail", returning(({ tran_id }) => closePayment(tran_id, "FAILED")));
gatewayRoutes.post("/cancel", returning(({ tran_id }) => closePayment(tran_id, "CANCELLED")));

/** Server to server. An error status makes the gateway try again. */
gatewayRoutes.post("/ipn", async (req, res) => {
  const body = callbackSchema.safeParse(req.body);
  if (!body.success || !hasValidSignature(req.body as Record<string, string>)) {
    // Names only: the values belong to the customer.
    const fields = Object.keys((req.body as object | undefined) ?? {}).join(",");
    console.error("SSLCommerz notice refused:", body.success ? "signature" : "fields", req.get("content-type"), fields);
    res.status(400).json({ success: false, message: "Invalid notification" });
    return;
  }
  await settlePayment(body.data.tran_id, body.data.val_id);
  res.json({ success: true });
});
