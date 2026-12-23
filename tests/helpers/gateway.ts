import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, vi } from "vitest";

interface Attempt {
  tran_id: string;
  amount: string;
  /** Set once the customer has paid on the gateway's page. */
  proof?: Record<string, string | null>;
}

const md5 = (value: string) => createHash("md5").update(value).digest("hex");

/** Stands in for sandbox.sslcommerz.com. Every other address still uses the network. */
export function useFakeGateway() {
  const attempts = new Map<string, Attempt>();
  const state = { down: false, asList: false, sessions: 0, lastForm: new URLSearchParams() };
  const realFetch = globalThis.fetch;

  const answer = (url: URL, body?: BodyInit | null) => {
    if (url.pathname.endsWith("/api.php")) {
      const form = new URLSearchParams(body as URLSearchParams);
      const tran_id = form.get("tran_id") ?? "";
      attempts.set(tran_id, { tran_id, amount: form.get("total_amount") ?? "" });
      state.sessions += 1;
      state.lastForm = form;
      return { status: "SUCCESS", GatewayPageURL: `https://sandbox.sslcommerz.com/pay/${tran_id}` };
    }
    if (url.pathname.endsWith("/validationserverAPI.php")) {
      const id = url.searchParams.get("val_id");
      const found = [...attempts.values()].find((attempt) => attempt.proof?.val_id === id);
      return found?.proof ?? { status: "INVALID_TRANSACTION" };
    }
    const attempt = attempts.get(url.searchParams.get("tran_id") ?? "");
    if (state.asList) return { APIConnect: "DONE", element: attempt?.proof ? [attempt.proof] : [] };
    // What the sandbox really sends for a single attempt.
    return { ...(attempt?.proof ?? { status: "INVALID_TRANSACTION", val_id: "" }), APIConnect: "DONE" };
  };

  beforeAll(() => {
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname !== "sandbox.sslcommerz.com") return realFetch(input, init);
      if (state.down) return Promise.reject(new Error("gateway down"));
      return Promise.resolve(Response.json(answer(url, init?.body)));
    });
  });
  beforeEach(() => {
    state.down = false;
    state.asList = false;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  return {
    state,
    lastTranId: () => [...attempts.keys()].at(-1) as string,
    /** The customer pays. Pass changes to make the gateway's record disagree with ours. */
    pay(tranId: string, changes: Record<string, string | null> = {}) {
      const attempt = attempts.get(tranId);
      if (!attempt) throw new Error(`Unknown transaction ${tranId}`);
      attempt.proof = {
        status: "VALID",
        tran_id: tranId,
        val_id: `val-${tranId}`,
        amount: attempt.amount,
        currency_type: "BDT",
        currency_amount: attempt.amount,
        bank_tran_id: `bank-${tranId}`,
        card_type: "BKASH-BKash",
        risk_level: "0",
        ...changes,
      };
      return { tran_id: tranId, val_id: attempt.proof.val_id as string };
    },
    /** Signs a callback body the way SSLCommerz does. */
    sign(body: Record<string, string>) {
      const keys = Object.keys(body);
      const all: Record<string, string> = { ...body, store_passwd: md5("teststore@ssl") };
      const text = Object.keys(all).sort().map((key) => `${key}=${all[key]}`).join("&");
      return { ...body, verify_key: keys.join(","), verify_sign: md5(text) };
    },
  };
}
