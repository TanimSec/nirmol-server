import mongoose from "mongoose";
import { z } from "zod";
import { connectDb } from "../src/config/db.js";
import { passwordSchema } from "../src/modules/users/user.schema.js";
import { DEMO_CUSTOMER, DEMO_OPERATOR } from "./demo/people.js";
import { seedDemo } from "./demo/seed.js";

const input = z.object({ DEMO_PASSWORD: passwordSchema }).safeParse(process.env);
if (!input.success) {
  console.error(`Set DEMO_PASSWORD in .env: ${input.error.issues[0]?.message}`);
  process.exit(1);
}

await connectDb();
try {
  const { requests, payments } = await seedDemo(input.data.DEMO_PASSWORD);
  console.log(`Added ${requests} requests and ${payments} payments.`);
  console.log(`Demo logins: ${DEMO_CUSTOMER} and ${DEMO_OPERATOR}, with DEMO_PASSWORD.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
