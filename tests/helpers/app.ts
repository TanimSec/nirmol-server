import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll } from "vitest";
import { app } from "../../src/app.js";
import { connectDb } from "../../src/config/db.js";
import type { Role } from "../../src/config/roles.js";
import { UserModel, type User } from "../../src/modules/users/user.model.js";
import { signToken } from "./issuer.js";

/** Call once at the top of a test file that needs the database. */
export function useDatabase() {
  beforeAll(async () => {
    await connectDb();
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

let count = 0;

/** Creates an account and returns it with a client that sends its token. */
export async function signedIn(role: Role, overrides: Partial<User> = {}) {
  const user = await UserModel.create({
    name: `Test ${role}`,
    email: `user${++count}@test.dev`,
    phone: "+8801712345678",
    role,
    status: "ACTIVE",
    ...overrides,
  });
  const token = await signToken(user.id as string);
  const send = (method: "get" | "post" | "patch" | "delete", path: string) =>
    request(app)[method](path).set("Authorization", `Bearer ${token}`);
  return { user, id: user.id as string, token, send };
}

export const api = request(app);
