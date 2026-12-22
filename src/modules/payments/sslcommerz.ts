import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import type { RequestDoc } from "../requests/request.model.js";
import type { PaymentDoc } from "./payment.model.js";

const BASE_URL = env.SSLCZ_IS_LIVE
  ? "https://securepay.sslcommerz.com"
  : "https://sandbox.sslcommerz.com";

const credentials = { store_id: env.SSLCZ_STORE_ID, store_passwd: env.SSLCZ_STORE_PASSWORD };

async function call(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${BASE_URL}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`SSLCommerz answered ${response.status}`);
  return response.json();
}

const sessionSchema = z.object({
  status: z.string(),
  failedreason: z.string().optional(),
  GatewayPageURL: z.string().optional(),
});

/** Opens a payment page for the saved final fee and returns its address. */
export async function createSession(payment: PaymentDoc, request: RequestDoc) {
  const { customer, pickup } = request;
  const callback = `${env.SERVER_URL}/api/payments/sslcommerz`;
  const session = sessionSchema.parse(
    await call("/gwprocess/v4/api.php", {
      method: "POST",
      body: new URLSearchParams({
        ...credentials,
        total_amount: payment.amount.toFixed(2),
        currency: payment.currency,
        tran_id: payment.tranId,
        success_url: `${callback}/success`,
        fail_url: `${callback}/fail`,
        cancel_url: `${callback}/cancel`,
        ipn_url: `${callback}/ipn`,
        cus_name: customer.name,
        cus_email: customer.email,
        cus_phone: customer.phone,
        cus_add1: pickup?.address ?? "",
        cus_city: pickup?.area?.city ?? "Dhaka",
        cus_postcode: "1200",
        cus_country: "Bangladesh",
        shipping_method: "NO",
        num_of_item: String(request.items.length),
        product_name: `Waste collection ${request.requestNumber}`,
        product_category: "Service",
        product_profile: "non-physical-goods",
      }),
    }),
  );
  if (session.status !== "SUCCESS" || !session.GatewayPageURL) {
    throw new Error(`SSLCommerz refused the session: ${session.failedreason ?? session.status}`);
  }
  return session.GatewayPageURL;
}

/** Numbers arrive as text. Everything else in the answer is ignored. */
const validationSchema = z.object({
  status: z.string(),
  tran_id: z.string().optional(),
  val_id: z.string().optional(),
  amount: z.coerce.number().optional(),
  currency_type: z.string().optional(),
  currency_amount: z.coerce.number().optional(),
  bank_tran_id: z.string().optional(),
  card_type: z.string().optional(),
  risk_level: z.coerce.string().optional(),
});
export type Validation = z.infer<typeof validationSchema>;

/** Asks the gateway about one payment. This answer is the only proof that money arrived. */
export async function validatePayment(valId: string) {
  const query = new URLSearchParams({ val_id: valId, ...credentials, v: "1", format: "json" });
  return validationSchema.parse(await call(`/validator/api/validationserverAPI.php?${query}`));
}

const lookupSchema = z.object({
  element: z.array(z.object({ status: z.string(), val_id: z.string().optional() })).default([]),
});

/** Finds a paid attempt by our own transaction ID, for when a callback never arrived. */
export async function findValidationId(tranId: string) {
  const query = new URLSearchParams({ tran_id: tranId, ...credentials, v: "1", format: "json" });
  const { element } = lookupSchema.parse(
    await call(`/validator/api/merchantTransIDvalidationAPI.php?${query}`),
  );
  return element.find((attempt) => isValid(attempt.status) && attempt.val_id)?.val_id;
}

export const isValid = (status: string) => status === "VALID" || status === "VALIDATED";

const md5 = (value: string) => createHash("md5").update(value).digest("hex");

/** Checks that a callback was signed with our store password. */
export function hasValidSignature(body: Record<string, string>) {
  if (!body.verify_sign || !body.verify_key) return false;
  const signed: Record<string, string> = { store_passwd: md5(env.SSLCZ_STORE_PASSWORD) };
  for (const key of body.verify_key.split(",")) signed[key] = body[key] ?? "";
  const text = Object.keys(signed)
    .sort()
    .map((key) => `${key}=${signed[key]}`)
    .join("&");
  return md5(text) === body.verify_sign;
}
