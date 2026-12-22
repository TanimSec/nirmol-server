import { generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { UserModel } from "../src/modules/users/user.model.js";
import { api, signedIn, useDatabase } from "./helpers/app.js";
import { signToken } from "./helpers/issuer.js";

useDatabase();

const me = (token: string) => api.get("/api/me").set("Authorization", `Bearer ${token}`);

describe("token checks", () => {
  it("refuses a request without a token", async () => {
    expect((await api.get("/api/me")).status).toBe(401);
  });

  it("refuses a scheme other than Bearer", async () => {
    const { token } = await signedIn("CUSTOMER");
    expect((await api.get("/api/me").set("Authorization", `Basic ${token}`)).status).toBe(401);
  });

  it("accepts a valid token", async () => {
    const { user, token } = await signedIn("CUSTOMER");
    const response = await me(token);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ email: user.email, role: "CUSTOMER" });
  });

  it("refuses expired, foreign and tampered tokens", async () => {
    const { id, token } = await signedIn("CUSTOMER");
    const { privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const [header, , signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: id, role: "ADMIN" })).toString("base64url");
    const bad = {
      expired: await signToken(id, { expiresIn: "-1m" }),
      "wrong issuer": await signToken(id, { issuer: "http://evil.test" }),
      "wrong audience": await signToken(id, { audience: "other-api" }),
      "wrong key": await signToken(id, { key: privateKey }),
      "changed payload": `${header}.${forged}.${signature}`,
      unsigned: `${Buffer.from('{"alg":"none"}').toString("base64url")}.${forged}.`,
      nonsense: "not-a-token",
    };
    for (const [name, value] of Object.entries(bad)) {
      expect((await me(value)).status, name).toBe(401);
    }
  });

  it("refuses a token for an account that no longer exists", async () => {
    const { user, token } = await signedIn("CUSTOMER");
    await user.deleteOne();
    expect((await me(token)).status).toBe(401);
  });

  it("locks out a deactivated account at once, even with a valid token", async () => {
    const { user, token } = await signedIn("OPERATOR");
    expect((await me(token)).status).toBe(200);
    await UserModel.updateOne({ _id: user._id }, { status: "INACTIVE" });
    expect((await me(token)).status).toBe(403);
  });

  it("takes the role from the database, not from the token", async () => {
    const { id } = await signedIn("CUSTOMER");
    const token = await signToken(id, { claims: { role: "ADMIN" } });
    const response = await api.post("/api/admin/operators").set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(403);
  });
});

describe("own profile", () => {
  it("updates name and phone, and saves the phone in one format", async () => {
    const { send } = await signedIn("CUSTOMER");
    const response = await send("patch", "/api/me").send({ name: " Rahim Uddin ", phone: "01712-345 678" });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ name: "Rahim Uddin", phone: "+8801712345678" });
  });

  it.each(["role", "status", "email", "mustChangePassword"])("refuses to change %s", async (field) => {
    const { user, send } = await signedIn("CUSTOMER");
    const response = await send("patch", "/api/me").send({ name: "New Name", [field]: "ADMIN" });
    expect(response.status).toBe(400);
    const saved = await UserModel.findById(user._id);
    expect(saved).toMatchObject({ role: "CUSTOMER", status: "ACTIVE", name: user.name });
  });

  it("names the field that is wrong", async () => {
    const { send } = await signedIn("CUSTOMER");
    const response = await send("patch", "/api/me").send({ phone: "12345" });
    expect(response.status).toBe(400);
    expect(response.body.details).toHaveProperty("phone");
  });
});
