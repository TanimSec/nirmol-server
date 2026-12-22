import mongoose from "mongoose";
import { z } from "zod";
import { connectDb } from "../src/config/db.js";
import { createStaffAccount } from "../src/modules/users/staff.service.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { emailSchema, passwordSchema } from "../src/modules/users/user.schema.js";

const admin = z
  .object({ ADMIN_EMAIL: emailSchema, ADMIN_PASSWORD: passwordSchema })
  .safeParse(process.env);

if (!admin.success) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env:");
  for (const issue of admin.error.issues) console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  process.exit(1);
}

await connectDb();
try {
  if (await UserModel.exists({ role: "ADMIN" })) {
    console.log("An admin already exists. Nothing was changed.");
  } else {
    await createStaffAccount({
      name: "Nirmol Admin",
      email: admin.data.ADMIN_EMAIL,
      password: admin.data.ADMIN_PASSWORD,
      role: "ADMIN",
      mustChangePassword: false,
    });
    console.log(`Admin created: ${admin.data.ADMIN_EMAIL}`);
  }
} finally {
  await mongoose.disconnect();
}
