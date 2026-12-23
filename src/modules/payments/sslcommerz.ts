import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../lib/api-error.js";
import type { RequestDoc } from "../requests/request.model.js";
import type { PaymentDoc } from "./payment.model.js";

const BASE_URL = env.SSLCZ_IS_LIVE
  ? "https://securepay.sslcommerz.com"
  : "https://sandbox.sslcommerz.com";

const credentials = { store_id: env.SSLCZ_STORE_ID, store_passwd: env.SSLCZ_STORE_PASSWORD };

function unavailable(problem: string) {
  console.error("SSLCommerz:", problem);
  return new ApiError(502, "The payment service is not answering. Please try again shortly.");
}

/** Any trouble with the gateway, including an answer we cannot read, is reported as its problem. */
async function call<T extends z.ZodType>(path: string, schema: T, init?: RequestInit): Promise<z.infer<T>> {
  try {
    const response = await fetch(`${BASE_URL}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    return schema.parse(await response.json());
  } catch (error) {
    throw unavailable((error as Error).message);
  }
}

/** The gateway limits most customer fields to 50 characters. */
const fit = (value: string) => value.slice(0, 50);

const sessionSchema = z.object({
  status: z.string(),
  failedreason: z.string().nullish(),
  GatewayPageURL: z.string().nullish(),
});

/** Opens a payment page for the saved final fee and returns its address. */
export async function createSession(payment: PaymentDoc, request: RequestDoc) {
  const { customer, pickup } = request;
  const callback = `${env.SERVER_URL}/api/payments/sslcommerz`;
  const session = await call("/gwprocess/v4/api.php", sessionSchema, {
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
      cus_name: fit(customer.name),
      cus_email: customer.email,
      cus_phone: customer.phone,
      cus_add1: fit(pickup?.address ?? ""),
      cus_city: fit(pickup?.area?.city ?? "Dhaka"),
      cus_postcode: "1200",
      cus_country: "Bangladesh",
      shipping_method: "NO",
      num_of_item: String(request.items.length),
      product_name: `Waste collection ${request.requestNumber}`,
      product_category: "Service",
      product_profile: "non-physical-goods",
    }),
  });
  if (session.status !== "SUCCESS" || !session.GatewayPageURL) {
    throw unavailable(`refused the session: ${session.failedreason ?? session.status}`);
  }
  return session.GatewayPageURL;
}

/** Numbers arrive as text. Everything else in the answer is ignored. */
const validationSchema = z.object({
  status: z.string(),
  tran_id: z.string().nullish(),
  val_id: z.string().nullish(),
  amount: z.coerce.number().nullish(),
  currency_type: z.string().nullish(),
  currency_amount: z.coerce.number().nullish(),
  bank_tran_id: z.string().nullish(),
  card_type: z.string().nullish(),
  risk_level: z.coerce.string().nullish(),
});
export type Validation = z.infer<typeof validationSchema>;

/** Asks the gateway about one payment. This answer is the only proof that money arrived. */
export async function validatePayment(valId: string) {
  const query = new URLSearchParams({ val_id: valId, ...credentials, v: "1", format: "json" });
  return call(`/validator/api/validationserverAPI.php?${query}`, validationSchema);
}

const attemptSchema = z.object({ status: z.string().nullish(), val_id: z.string().nullish() });
/** One attempt arrives as the answer itself, several as a list. */
const lookupSchema = attemptSchema.extend({ element: z.array(attemptSchema).nullish() });

/** Finds a paid attempt by our own transaction ID, for when a callback never arrived. */
export async function findValidationId(tranId: string) {
  const query = new URLSearchParams({ tran_id: tranId, ...credentials, v: "1", format: "json" });
  const answer = await call(`/validator/api/merchantTransIDvalidationAPI.php?${query}`, lookupSchema);
  const attempts = answer.element ?? [answer];
  return attempts.find((attempt) => isValid(attempt.status) && attempt.val_id)?.val_id;
}

export const isValid = (status?: string | null) => status === "VALID" || status === "VALIDATED";

const md5 = (value: string) => createHash("md5").update(value).digest("hex");

/** Checks that a callback was signed with our store password. */
export function hasValidSignature(body: Record<string, string>) {
  if (!body.verify_sign || !body.verify_key) return false;
  const signed: Record<string, string> = { store_passwd: md5(env.SSLCZ_STORE_PASSWORD) };
  // The server notice lists tran_date but does not send it, and the gateway signs only what it sends.
  for (const key of body.verify_key.split(",")) {
    const value = body[key];
    if (value !== undefined) signed[key] = value;
  }
  const text = Object.keys(signed)
    .sort()
    .map((key) => `${key}=${signed[key]}`)
    .join("&");
  return md5(text) === body.verify_sign;
}
