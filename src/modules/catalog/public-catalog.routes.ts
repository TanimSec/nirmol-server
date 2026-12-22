import { Router } from "express";
import { notFound } from "../../lib/api-error.js";
import { sendData } from "../../lib/respond.js";
import { AreaModel } from "./area.model.js";
import { CategoryModel } from "./category.model.js";

/** What visitors can see: active entries only. */
export const publicCatalogRoutes = Router();

publicCatalogRoutes.get("/categories", async (_req, res) => {
  sendData(res, await CategoryModel.find({ isActive: true }).sort("createdAt _id"));
});

publicCatalogRoutes.get("/categories/:id", async (req, res) => {
  const category = await CategoryModel.findOne({ _id: req.params.id, isActive: true });
  if (!category) throw notFound("Category");
  sendData(res, category);
});

publicCatalogRoutes.get("/areas", async (_req, res) => {
  sendData(res, await AreaModel.find({ isActive: true }).sort("city name"));
});
