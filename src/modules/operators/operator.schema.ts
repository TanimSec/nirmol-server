import { z } from "zod";
import { emailSchema, nameSchema, passwordSchema, phoneSchema } from "../users/user.schema.js";

export const createOperatorSchema = z.strictObject({
  name: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});
