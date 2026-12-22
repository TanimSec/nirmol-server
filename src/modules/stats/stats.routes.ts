import { Router } from "express";
import { sendData } from "../../lib/respond.js";
import { currentUser } from "../../middleware/auth.js";
import {
  adminAnalytics,
  adminSummary,
  customerSummary,
  operatorSummary,
  publicImpact,
} from "./summaries.js";

/** Each router is mounted under a path that already requires the matching role. */
export const customerStatsRoutes = Router();
customerStatsRoutes.get("/stats", async (req, res) => {
  sendData(res, await customerSummary(currentUser(req)._id));
});

export const operatorStatsRoutes = Router();
operatorStatsRoutes.get("/stats", async (req, res) => {
  sendData(res, await operatorSummary(currentUser(req)._id));
});

export const adminStatsRoutes = Router();
adminStatsRoutes.get("/stats", async (_req, res) => {
  sendData(res, await adminSummary());
});
adminStatsRoutes.get("/analytics", async (_req, res) => {
  sendData(res, await adminAnalytics());
});

export const publicStatsRoutes = Router();
publicStatsRoutes.get("/impact", async (_req, res) => {
  sendData(res, await publicImpact());
});
