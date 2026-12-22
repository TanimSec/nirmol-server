import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";

describe("parseEnv", () => {
  it("accepts a complete environment", () => {
    expect(parseEnv(process.env).SSLCZ_IS_LIVE).toBe(false);
  });

  it("names every missing variable", () => {
    expect(() => parseEnv({})).toThrow(/MONGODB_URI[\s\S]*GEMINI_API_KEY/);
  });

  it("rejects a short auth secret", () => {
    expect(() => parseEnv({ ...process.env, BETTER_AUTH_SECRET: "short" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("rejects a client URL with a trailing slash", () => {
    expect(() => parseEnv({ ...process.env, CLIENT_URL: "http://a.test/" })).toThrow(/CLIENT_URL/);
  });
});
