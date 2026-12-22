import type { Response } from "express";
import type { Model, QueryFilter } from "mongoose";
import { z } from "zod";

/** Page, size, search and sort, shared by every list. Sort fields come from a fixed list. */
export const listSchema = (sorts: string[], fallback: string) =>
  z.object({
    q: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
    sort: z.enum([...sorts, ...sorts.map((sort) => `-${sort}`)]).default(fallback),
  });

export const activeFilter = z.object({ isActive: z.stringbool().optional() });

/** Search text is matched literally: "a.*" finds only "a.*". */
export const contains = (value: string) => ({
  $regex: value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  $options: "i",
});

// Mongoose model types do not accept one another, so shared helpers take any model.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyModel = Model<any>;

interface Page {
  page: number;
  limit: number;
  sort: string;
}

export async function findPage<M extends AnyModel>(
  model: M,
  filter: QueryFilter<unknown>,
  { page, limit, sort }: Page,
) {
  const [items, total] = await Promise.all([
    // _id breaks ties, so an item never repeats or disappears between pages.
    model.find(filter).sort(`${sort} _id`).skip((page - 1) * limit).limit(limit),
    model.countDocuments(filter),
  ]);
  return { items, meta: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

export function sendPage(res: Response, { items, meta }: { items: unknown[]; meta: object }) {
  res.json({ success: true, data: items, meta });
}
