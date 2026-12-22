import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { getAuth } from "../src/lib/auth.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { createStaffAccount } from "../src/modules/users/staff.service.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";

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
