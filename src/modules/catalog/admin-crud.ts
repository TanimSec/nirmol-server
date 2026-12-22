import { Router } from "express";
import type { Types } from "mongoose";
import type { ZodObject } from "zod";
import { conflict, notFound } from "../../lib/api-error.js";
import { activeFilter, contains, findPage, listSchema, sendPage, type AnyModel } from "../../lib/listing.js";
import { sendData } from "../../lib/respond.js";
import { RequestModel } from "../requests/request.model.js";

interface Resource {
  label: string;
  model: AnyModel;
  schema: ZodObject;
  searchIn: string[];
  sorts: string[];
  /** Where a collection request keeps this resource's ID. */
  usedAt: string;
  /** Any other reason to refuse a delete, as a message for the admin. */
  blockedBy?: (id: Types.ObjectId) => Promise<string | null>;
}

/** Create, list, read, edit and delete for the lists an admin manages. */
export function adminCrud(resource: Resource) {
  const { label, model, schema, usedAt } = resource;
  const listQuery = listSchema([...resource.sorts, "name", "createdAt"], "name").extend(activeFilter.shape);
  const router = Router();

  router.get("/", async (req, res) => {
    const { q, isActive, ...page } = listQuery.parse(req.query);
    const filter = {
      ...(q && { $or: resource.searchIn.map((field) => ({ [field]: contains(q) })) }),
      ...(isActive !== undefined && { isActive }),
    };
    sendPage(res, await findPage(model, filter, page));
  });

  router.get("/:id", async (req, res) => {
    const item = await model.findById(req.params.id);
    if (!item) throw notFound(label);
    sendData(res, item);
  });

  router.post("/", async (req, res) => {
    sendData(res, await model.create(schema.parse(req.body)), `${label} created`, 201);
  });

  router.patch("/:id", async (req, res) => {
    const item = await model.findById(req.params.id);
    if (!item) throw notFound(label);
    item.set(schema.partial().parse(req.body));
    await item.save();
    sendData(res, item, `${label} updated`);
  });

  router.delete("/:id", async (req, res) => {
    const item = await model.findById(req.params.id);
    if (!item) throw notFound(label);
    if (await RequestModel.exists({ [usedAt]: item._id })) {
      throw conflict(`This ${label.toLowerCase()} is used in collection records. Deactivate it instead.`);
    }
    const reason = await resource.blockedBy?.(item._id);
    if (reason) throw conflict(reason);
    await item.deleteOne();
    sendData(res, null, `${label} deleted`);
  });

  return router;
}
