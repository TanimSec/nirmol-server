import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { connectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler, routeNotFound } from "./middleware/error-handler.js";

export const app = express();

app.set("trust proxy", 1);
app.use(helmet());
// A fixed origin, not a function that rejects: SSLCommerz posts callbacks with its own Origin header.
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json({ limit: "100kb" }));

app.get("/", (_req, res) => {
  res.json({ success: true, message: "Nirmol API" });
});

app.use("/api", async (_req, _res, next) => {
  await connectDb();
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ success: true, data: { database: mongoose.connection.readyState === 1 } });
});

app.use(routeNotFound);
app.use(errorHandler);
