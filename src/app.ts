import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { connectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { requireAuth, requireRole } from "./middleware/auth.js";
import { errorHandler, routeNotFound } from "./middleware/error-handler.js";
import { apiLimit } from "./middleware/rate-limit.js";
import { chatRoutes } from "./modules/assistant/chat.routes.js";
import { adminCatalogRoutes } from "./modules/catalog/admin-catalog.routes.js";
import { publicCatalogRoutes } from "./modules/catalog/public-catalog.routes.js";
import { notificationRoutes } from "./modules/notifications/notification.routes.js";
import { adminOperatorRoutes } from "./modules/operators/admin-operators.routes.js";
import { adminPaymentRoutes } from "./modules/payments/admin-payments.routes.js";
import { customerPaymentRoutes } from "./modules/payments/customer-payments.routes.js";
import { gatewayRoutes } from "./modules/payments/gateway.routes.js";
import { adminRequestRoutes } from "./modules/requests/admin-requests.routes.js";
import { customerRequestRoutes } from "./modules/requests/customer-requests.routes.js";
import { operatorRequestRoutes } from "./modules/requests/operator-requests.routes.js";
import {
  adminStatsRoutes,
  customerStatsRoutes,
  operatorStatsRoutes,
  publicStatsRoutes,
} from "./modules/stats/stats.routes.js";
import { uploadRoutes } from "./modules/uploads/upload.routes.js";
import { meRoutes } from "./modules/users/me.routes.js";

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

// A real ping: after a pause the connection can look closed while the driver is already reconnecting.
app.get("/api/health", async (_req, res) => {
  const database = await mongoose.connection.db!.command({ ping: 1 }).then(() => true, () => false);
  res.json({ success: true, data: { database } });
});

// Before the limit: many customers' callbacks can arrive from the gateway's few addresses.
app.use("/api/payments/sslcommerz", gatewayRoutes);
app.use("/api", apiLimit);

app.use("/api", publicCatalogRoutes);
app.use("/api", publicStatsRoutes);
app.use("/api/ai", chatRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/me", meRoutes);
app.use("/api/notifications", notificationRoutes);

app.use("/api/customer", requireAuth, requireRole("CUSTOMER"));
app.use("/api/customer", customerStatsRoutes);
app.use("/api/customer", customerPaymentRoutes);
app.use("/api/customer/requests", customerRequestRoutes);

app.use("/api/operator", requireAuth, requireRole("OPERATOR"));
app.use("/api/operator", operatorStatsRoutes);
app.use("/api/operator", operatorRequestRoutes);

app.use("/api/admin", requireAuth, requireRole("ADMIN"));
app.use("/api/admin", adminStatsRoutes);
app.use("/api/admin", adminCatalogRoutes);
app.use("/api/admin", adminPaymentRoutes);
app.use("/api/admin/operators", adminOperatorRoutes);
app.use("/api/admin/requests", adminRequestRoutes);

app.use(routeNotFound);
app.use(errorHandler);

/** Vercel runs this through app.js. Locally, server.ts listens on a port. */
export default app;
