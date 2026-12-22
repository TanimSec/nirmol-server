import mongoose from "mongoose";
import { env } from "./env.js";

let pending: Promise<typeof mongoose> | undefined;

/** One shared connection. Serverless calls that arrive together wait for the same attempt. */
export function connectDb() {
  pending ??= mongoose
    .connect(env.MONGODB_URI, { dbName: env.DB_NAME, serverSelectionTimeoutMS: 8000 })
    .catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
