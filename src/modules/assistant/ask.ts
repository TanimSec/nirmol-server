import { GoogleGenAI } from "@google/genai";
import type { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../lib/api-error.js";
import type { chatSchema } from "./chat.schema.js";
import { buildInstruction } from "./instruction.js";

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

type Messages = z.infer<typeof chatSchema>["messages"];

/** The conversation is sent each time and never stored at Google. */
export async function ask(messages: Messages) {
  const system_instruction = await buildInstruction();
  const firstQuestion = messages.findIndex((message) => message.role === "user");
  const input = messages.slice(firstQuestion).map(({ role, text }) => {
    const content = [{ type: "text" as const, text }];
    return role === "user"
      ? { type: "user_input" as const, content }
      : { type: "model_output" as const, content };
  });

  let answer: string | undefined;
  try {
    const interaction = await ai.interactions.create(
      {
        model: env.GEMINI_MODEL,
        system_instruction,
        input,
        store: false,
        // The limit covers the model's own reasoning as well as the answer.
        generation_config: { max_output_tokens: 2048, thinking_level: "low" },
      },
      // The SDK would retry four times, each with its own timeout, while the visitor waits.
      { timeout_ms: 25_000, retries: { strategy: "none" } },
    );
    answer = interaction.output_text?.trim();
  } catch (error) {
    const { status, message } = error as { status?: number; message?: string };
    console.error("Gemini request failed:", status, message);
    throw status === 429
      ? new ApiError(503, "The assistant is busy right now. Try again in a minute.")
      : new ApiError(502, "The assistant could not answer. Please try again.");
  }
  if (!answer) throw new ApiError(502, "The assistant had no answer. Try asking in another way.");
  return answer;
}
