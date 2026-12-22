import { model, Schema, type HydratedDocument, type InferSchemaType } from "mongoose";
import { ROLES, USER_STATUSES } from "../../config/roles.js";

/** Better Auth writes this collection. The unique index here is what stops two sign-ups racing on one email. */
const userSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    emailVerified: { type: Boolean, default: false },
    image: { type: String, default: null },
    phone: { type: String, default: null },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: USER_STATUSES, required: true },
    mustChangePassword: { type: Boolean, default: false },
  },
  { collection: "user", timestamps: true, versionKey: false },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model("User", userSchema);

export const toPublicUser = (user: UserDoc) => ({
  id: user.id as string,
  name: user.name,
  email: user.email,
  phone: user.phone ?? null,
  image: user.image ?? null,
  role: user.role,
  status: user.status,
  mustChangePassword: user.mustChangePassword,
  createdAt: user.createdAt,
});
