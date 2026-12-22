import { beforeAll, describe, expect, it } from "vitest";
import { CategoryModel } from "../src/modules/catalog/category.model.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";
import { makeArea, makeCategory, makeCenter } from "./helpers/fixtures.js";

useDatabase();

type Client = Awaited<ReturnType<typeof signedIn>>;
let admin: Client;
beforeAll(async () => {
  admin = await signedIn("ADMIN");
});

const paper = {
  name: "Paper",
  description: "Newspapers and cartons",
  image: "/images/paper.jpg",
  pricePerKg: 12.5,
  acceptedExamples: ["Cartons"],
  streamColor: "paper",
};

it("reports a reachable database", async () => {
  const response = await api.get("/api/health");
  expect(response.body.data).toEqual({ database: true });
});

describe("managing categories", () => {
  it("creates, reads, edits and deletes", async () => {
    const created = await admin.send("post", "/api/admin/categories").send(paper);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ ...paper, isActive: true });
    expect(created.body.data).not.toHaveProperty("_id");

    const path = `/api/admin/categories/${created.body.data.id}`;
    const edited = await admin.send("patch", path).send({ pricePerKg: 14 });
    expect(edited.body.data).toMatchObject({ name: "Paper", pricePerKg: 14 });
    expect((await admin.send("get", path)).body.data.pricePerKg).toBe(14);

    expect((await admin.send("delete", path)).status).toBe(200);
    expect((await admin.send("get", path)).status).toBe(404);
  });

  it("keeps a category that a recycling center accepts", async () => {
    const category = await makeCategory();
    const center = await makeCenter({ acceptedCategories: [category._id] });
    const path = `/api/admin/categories/${category.id}`;
    const refused = await admin.send("delete", path);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain(center.name);

    await admin.send("patch", `/api/admin/centers/${center.id}`).send({ acceptedCategories: [] });
    expect((await admin.send("delete", path)).status).toBe(200);
  });

  it("keeps a deactivated category inactive when another field is edited", async () => {
    const category = await makeCategory({ isActive: false, streamColor: "glass" });
    const response = await admin
      .send("patch", `/api/admin/categories/${category.id}`)
      .send({ pricePerKg: 20 });
    expect(response.body.data).toMatchObject({ isActive: false, streamColor: "glass" });
  });

  it("refuses the same name in another letter case", async () => {
    await makeCategory({ name: "Textile" });
    const response = await admin
      .send("post", "/api/admin/categories")
      .send({ ...paper, name: "TEXTILE" });
    expect(response.status).toBe(409);
  });

  it.each([
    ["no image", { image: undefined }, "image"],
    ["an image from another site", { image: "https://evil.test/a.jpg" }, "image"],
    ["a negative price", { pricePerKg: -1 }, "pricePerKg"],
    ["a price with three decimals", { pricePerKg: 1.234 }, "pricePerKg"],
    ["a price sent as text", { pricePerKg: "12" }, "pricePerKg"],
    ["a short description", { description: "x" }, "description"],
  ])("refuses %s", async (_name, change, field) => {
    const response = await admin.send("post", "/api/admin/categories").send({ ...paper, ...change });
    expect(response.status).toBe(400);
    expect(response.body.details).toHaveProperty(field);
  });

  it("answers 400 for an ID that is not an ID", async () => {
    expect((await admin.send("get", "/api/admin/categories/nope")).status).toBe(400);
  });
});

describe("lists", () => {
  beforeAll(async () => {
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        makeArea({ name: `Ward ${String(i + 1).padStart(2, "0")}`, isActive: i % 2 === 0 }),
      ),
    );
  });
  const names = (response: { body: { data: { name: string }[] } }) =>
    response.body.data.map((area) => area.name);

  it("pages and sorts", async () => {
    const page = await admin.send("get", "/api/admin/areas?q=ward&limit=5&page=3&sort=-name");
    expect(names(page)).toEqual(["Ward 02", "Ward 01"]);
    expect(page.body.meta).toEqual({ page: 3, limit: 5, total: 12, pages: 3 });
  });

  it("filters by status", async () => {
    const active = await admin.send("get", "/api/admin/areas?q=ward&isActive=true");
    expect(active.body.meta.total).toBe(6);
  });

  it("treats search text literally", async () => {
    expect((await admin.send("get", "/api/admin/areas?q=.*")).body.meta.total).toBe(0);
    // Express reads this as an unknown name, never as a query operator.
    expect((await admin.send("get", "/api/admin/areas?q[$ne]=x")).body.meta.total).toBeGreaterThan(11);
    expect((await admin.send("get", "/api/admin/areas?q=a&q=b")).status).toBe(400);
  });

  it("refuses unknown sort fields and oversized pages", async () => {
    expect((await admin.send("get", "/api/admin/areas?sort=password")).status).toBe(400);
    expect((await admin.send("get", "/api/admin/areas?limit=5000")).status).toBe(400);
  });
});

describe("what visitors see", () => {
  it("shows active categories only", async () => {
    await CategoryModel.deleteMany();
    const [shown, hidden] = [await makeCategory(), await makeCategory({ isActive: false })];
    const list = await api.get("/api/categories");
    expect(list.body.data.map((category: { id: string }) => category.id)).toEqual([shown.id]);
    expect((await api.get(`/api/categories/${shown.id}`)).status).toBe(200);
    expect((await api.get(`/api/categories/${hidden.id}`)).status).toBe(404);
  });

  it("shows active areas only", async () => {
    const areas = (await api.get("/api/areas")).body.data as { isActive: boolean }[];
    expect(areas.length).toBeGreaterThan(0);
    expect(areas.every((area) => area.isActive)).toBe(true);
  });
});

it.each(["categories", "areas", "centers"])("closes /admin/%s to other roles", async (path) => {
  expect((await api.get(`/api/admin/${path}`)).status).toBe(401);
  for (const role of ["CUSTOMER", "OPERATOR"] as const) {
    const { send } = await signedIn(role);
    expect((await send("get", `/api/admin/${path}`)).status).toBe(403);
    expect((await send("post", `/api/admin/${path}`).send({})).status).toBe(403);
  }
});
