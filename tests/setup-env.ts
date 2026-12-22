import { randomUUID } from "node:crypto";
import { issuerUrl } from "./helpers/issuer.js";

Object.assign(process.env, {
  NODE_ENV: "test",
  MONGODB_URI: process.env.TEST_MONGODB_URI,
  DB_NAME: `test_${randomUUID()}`,
  BETTER_AUTH_SECRET: "test-only-secret-with-at-least-32-characters",
  CLIENT_URL: issuerUrl,
  SERVER_URL: "http://server.test",
  JWT_AUDIENCE: "nirmol-api",
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_API_SECRET: "test",
  SSLCZ_STORE_ID: "teststore",
  SSLCZ_STORE_PASSWORD: "teststore@ssl",
  SSLCZ_IS_LIVE: "false",
  GEMINI_API_KEY: "test",
  GEMINI_MODEL: "test-model",
});
