import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { getAuth } from "../src/lib/auth.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { createStaffAccount } from "../src/modules/users/staff.service.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";
import { makeWorld, requestAt } from "./helpers/workflow.js";

useDatabase();

const operator = (email: string) => ({
  name: "Karim Mia",
  email,
  phone: "01812345678",
  password: "Temp-pass-1",
});

describe("creating operators", () => {
  it("creates an operator who can log in and must change the password", async () => {
    const admin = await signedIn("ADMIN");
    const response = await admin.send("post", "/api/admin/operators").send(operator("Karim@Test.dev"));
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      email: "karim@test.dev",
      role: "OPERATOR",
      status: "ACTIVE",
      phone: "+8801812345678",
      mustChangePassword: true,
    });
    expect(JSON.stringify(response.body)).not.toContain("Temp-pass-1");

    const login = await getAuth().api.signInEmail({
      body: { email: "karim@test.dev", password: "Temp-pass-1" },
    });
    expect(login.user.id).toBe(response.body.data.id);
  });

  it("stores a hash, never the password", async () => {
    const account = await mongoose.connection.collection("account").findOne({ providerId: "credential" });
    expect(account?.password).toBeTruthy();
    expect(account?.password).not.toContain("Temp-pass-1");
  });

  it("refuses an email that is taken and leaves that account alone", async () => {
    const admin = await signedIn("ADMIN");
    const customer = await signedIn("CUSTOMER");
    const response = await admin
      .send("post", "/api/admin/operators")
      .send(operator(customer.user.email.toUpperCase()));
    expect(response.status).toBe(409);
    expect((await UserModel.findById(customer.id))?.role).toBe("CUSTOMER");
  });

  it("creates one account when the same email is sent twice together", async () => {
    const admin = await signedIn("ADMIN");
    const send = () => admin.send("post", "/api/admin/operators").send(operator("twice@test.dev"));
    const statuses = (await Promise.all([send(), send()])).map((response) => response.status);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await UserModel.countDocuments({ email: "twice@test.dev" })).toBe(1);
    expect((await UserModel.findOne({ email: "twice@test.dev" }))?.role).toBe("OPERATOR");
  });

  it("removes the account if the role cannot be saved", async () => {
    await expect(
      createStaffAccount({
        ...operator("broken@test.dev"),
        role: "WIZARD" as "ADMIN",
        mustChangePassword: false,
      }),
    ).rejects.toThrow();
    expect(await UserModel.exists({ email: "broken@test.dev" })).toBeNull();
  });

  it("refuses a role sent in the body", async () => {
    const admin = await signedIn("ADMIN");
    const response = await admin
      .send("post", "/api/admin/operators")
      .send({ ...operator("sneaky@test.dev"), role: "ADMIN" });
    expect(response.status).toBe(400);
  });

  it("is closed to everyone but admins", async () => {
    expect((await api.post("/api/admin/operators").send(operator("x@test.dev"))).status).toBe(401);
    for (const role of ["CUSTOMER", "OPERATOR"] as const) {
      const { send } = await signedIn(role);
      expect((await send("post", "/api/admin/operators").send(operator("x@test.dev"))).status).toBe(403);
    }
  });

  it("blocks work until a temporary password is changed", async () => {
    const admin = await signedIn("ADMIN", { mustChangePassword: true });
    expect((await admin.send("post", "/api/admin/operators").send(operator("y@test.dev"))).status).toBe(403);
    expect((await admin.send("get", "/api/me")).status).toBe(200);
  });
});

describe("managing operators", () => {
  it("lists operators with their work, and never other roles", async () => {
    const world = await makeWorld();
    await UserModel.updateOne({ _id: world.operator.id }, { name: "Findable Rahim" });
    await requestAt(world, "SCHEDULED");
    const rejected = await requestAt(world, "APPROVED");
    await world.admin.send("patch", `/api/admin/requests/${rejected.id}/reject`).send({ reason: "Outside the area" });

    const { body } = await world.admin.send("get", "/api/admin/operators?q=findable");
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ id: world.operator.id, totalRequests: 2, openRequests: 1 });

    const all = await world.admin.send("get", "/api/admin/operators?limit=50");
    expect(new Set(all.body.data.map((user: { role: string }) => user.role))).toEqual(new Set(["OPERATOR"]));
  });

  it("shows one operator with statistics and assigned requests", async () => {
    const world = await makeWorld();
    const request = await requestAt(world, "COLLECTED");
    const { body } = await world.admin.send("get", `/api/admin/operators/${world.operator.id}`);
    expect(body.data).toMatchObject({ id: world.operator.id, stats: { totalAssigned: 1, collectedKg: 23.5 } });

    const list = await world.admin.send("get", `/api/admin/requests?operator=${world.operator.id}`);
    expect(list.body.data.map((item: { id: string }) => item.id)).toEqual([request.id]);
  });

  it("cannot read or change someone who is not an operator", async () => {
    const world = await makeWorld();
    for (const id of [world.customer.id, world.admin.id]) {
      const path = `/api/admin/operators/${id}`;
      expect((await world.admin.send("get", path)).status).toBe(404);
      expect((await world.admin.send("patch", path).send({ status: "INACTIVE" })).status).toBe(404);
      expect((await world.admin.send("delete", path)).status).toBe(404);
    }
  });

  it("updates details and refuses a taken email or a role", async () => {
    const world = await makeWorld();
    const path = `/api/admin/operators/${world.operator.id}`;
    const saved = await world.admin.send("patch", path).send({ name: "New Name", phone: "01912345678" });
    expect(saved.body.data).toMatchObject({ name: "New Name", phone: "+8801912345678" });

    const taken = await world.admin.send("patch", path).send({ email: world.customer.user.email });
    expect(taken.status).toBe(409);
    expect(taken.body.message).toContain("email");
    expect((await world.admin.send("patch", path).send({ role: "ADMIN" })).status).toBe(400);
  });

  it("deactivates at once, reports open work and signs the operator out", async () => {
    const world = await makeWorld();
    await requestAt(world, "SCHEDULED");
    const sessions = mongoose.connection.collection("session");
    await sessions.insertOne({ userId: world.operator.user._id, token: "open" });

    const path = `/api/admin/operators/${world.operator.id}`;
    const { body } = await world.admin.send("patch", path).send({ status: "INACTIVE" });
    expect(body.data).toMatchObject({ status: "INACTIVE", openRequests: 1 });
    expect(await sessions.countDocuments({ userId: world.operator.user._id })).toBe(0);
    expect((await world.operator.send("get", "/api/operator/requests")).status).toBe(403);

    await world.admin.send("patch", path).send({ status: "ACTIVE" });
    expect((await world.operator.send("get", "/api/operator/requests")).status).toBe(200);
  });

  it("deletes an unused operator completely", async () => {
    const admin = await signedIn("ADMIN");
    const created = await admin.send("post", "/api/admin/operators").send(operator("unused@test.dev"));
    const id = created.body.data.id as string;
    expect((await admin.send("delete", `/api/admin/operators/${id}`)).status).toBe(200);
    expect(await UserModel.exists({ _id: id })).toBeNull();
    const accounts = mongoose.connection.collection("account");
    expect(await accounts.countDocuments({ userId: new mongoose.Types.ObjectId(id) })).toBe(0);
  });

  it("keeps an operator who has collection records", async () => {
    const world = await makeWorld();
    await requestAt(world, "APPROVED");
    const response = await world.admin.send("delete", `/api/admin/operators/${world.operator.id}`);
    expect(response.status).toBe(409);
    expect(await UserModel.exists({ _id: world.operator.id })).not.toBeNull();
  });
});
