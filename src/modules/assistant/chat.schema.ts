import { z } from "zod";
import { text } from "../../lib/fields.js";

export const chatSchema = z.strictObject({
  messages: z
    .array(
      z.discriminatedUnion("role", [
        z.strictObject({ role: z.literal("user"), text: text(1, 1000) }),
        z.strictObject({ role: z.literal("assistant"), text: text(1, 8000) }),
      ]),
    )
    .min(1, "Write a message")
    .max(10, "Send the last 10 messages only")
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be yours"),
});
