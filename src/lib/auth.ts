import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import mongoose from "mongoose";
import { env } from "../config/env.js";

/**
 * Never mounted on a route. Express uses it only to create staff accounts with the same
 * password hashing as the login in nirmol-client. The fields must match that repo's src/lib/auth.ts.
 */
function createAuth() {
  const client = mongoose.connection.getClient();
  return betterAuth({
    baseURL: env.CLIENT_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: mongodbAdapter(client.db(env.DB_NAME), { client }),
    emailAndPassword: { enabled: true, autoSignIn: false },
    user: {
      additionalFields: {
        phone: { type: "string", required: false },
        role: { type: "string", input: false, defaultValue: "CUSTOMER" },
        status: { type: "string", input: false, defaultValue: "ACTIVE" },
        mustChangePassword: { type: "boolean", input: false, defaultValue: false },
      },
    },
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

/** Call after connectDb. */
export const getAuth = () => (auth ??= createAuth());
