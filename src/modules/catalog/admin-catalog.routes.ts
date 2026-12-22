import { Router } from "express";
import { adminCrud } from "./admin-crud.js";
import { AreaModel } from "./area.model.js";
import { areaSchema, categorySchema, centerSchema } from "./catalog.schema.js";
import { CategoryModel } from "./category.model.js";
import { CenterModel } from "./center.model.js";

/** Mounted under /api/admin, which already requires an admin. */
export const adminCatalogRoutes = Router();

adminCatalogRoutes.use(
  "/categories",
  adminCrud({
    label: "Category",
    model: CategoryModel,
    schema: categorySchema,
    searchIn: ["name", "description"],
    sorts: ["pricePerKg"],
    usedAt: "items.category",
    blockedBy: async (id) => {
      const center = await CenterModel.findOne({ acceptedCategories: id });
      return center && `${center.name} accepts this category. Remove it there first.`;
    },
  }),
);

adminCatalogRoutes.use(
  "/areas",
  adminCrud({
    label: "Area",
    model: AreaModel,
    schema: areaSchema,
    searchIn: ["name", "city"],
    sorts: ["city"],
    usedAt: "pickup.area.id",
  }),
);

adminCatalogRoutes.use(
  "/centers",
  adminCrud({
    label: "Recycling center",
    model: CenterModel,
    schema: centerSchema,
    searchIn: ["name", "address"],
    sorts: [],
    usedAt: "items.recycling.center.id",
  }),
);
