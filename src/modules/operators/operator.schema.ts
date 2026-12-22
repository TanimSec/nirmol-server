import { z } from "zod";
import { USER_STATUSES } from "../../config/roles.js";
import { listSchema } from "../../lib/listing.js";
import { emailSchema, nameSchema, passwordSchema, phoneSchema } from "../users/user.schema.js";

export const createOperatorSchema = z.strictObject({
  name: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export const updateOperatorSchema = z
  .strictObject({
    name: nameSchema,
    email: emailSchema,
    phone: phoneSchema,
    status: z.enum(USER_STATUSES),
  })
  .partial();

export const listOperatorsSchema = listSchema(["name", "email", "createdAt"], "name").extend({
  status: z.enum(USER_STATUSES).optional(),
});
