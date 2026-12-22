import { Router } from "express";
import { sendData } from "../../lib/respond.js";
import { chatLimit } from "../../middleware/rate-limit.js";
import { ask } from "./ask.js";
import { chatSchema } from "./chat.schema.js";

/** Open to visitors, because people ask before they register. */
export const chatRoutes = Router();

chatRoutes.post("/chat", chatLimit, async (req, res) => {
  const { messages } = chatSchema.parse(req.body);
  sendData(res, { reply: await ask(messages) });
});
