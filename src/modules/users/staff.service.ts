import { APIError } from "better-auth/api";
import { Types } from "mongoose";
import type { Role } from "../../config/roles.js";
import { conflict } from "../../lib/api-error.js";
import { getAuth } from "../../lib/auth.js";
import { UserModel } from "./user.model.js";

interface StaffAccount {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role: Exclude<Role, "CUSTOMER">;
  mustChangePassword: boolean;
}

const emailTaken = () => conflict("An account with this email already exists");

/** Better Auth creates the account as a customer, then this app raises the role. */
export async function createStaffAccount({ role, mustChangePassword, ...account }: StaffAccount) {
  if (await UserModel.exists({ email: account.email })) throw emailTaken();

  const { user } = await getAuth()
    .api.signUpEmail({ body: account })
    .catch(async (error: unknown) => {
      const lostRace = error instanceof APIError && (await UserModel.exists({ email: account.email }));
      throw lostRace ? emailTaken() : error;
    });

  try {
    const created = await UserModel.findByIdAndUpdate(
      user.id,
      { role, mustChangePassword },
      { returnDocument: "after", runValidators: true },
    );
    // For a duplicate email Better Auth reports success with an ID that does not exist.
    if (!created) throw emailTaken();
    return created;
  } catch (error) {
    await deleteAccount(user.id);
    throw error;
  }
}

/** Better Auth owns this collection. Without a session the website shows the login page. */
export const endSessions = (userId: Types.ObjectId) =>
  UserModel.db.collection("session").deleteMany({ userId });

export async function deleteAccount(id: string) {
  const userId = new Types.ObjectId(id);
  await UserModel.deleteOne({ _id: userId });
  await UserModel.db.collection("account").deleteMany({ userId });
  await endSessions(userId);
}
