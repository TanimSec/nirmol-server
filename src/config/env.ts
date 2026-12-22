import "dotenv/config";
import { z } from "zod";

const origin = z
  .url()
  .refine((value) => !value.endsWith("/"), "must not end with a slash");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1),
  DB_NAME: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(32),
  CLIENT_URL: origin,
  SERVER_URL: origin,
  JWT_AUDIENCE: z.string().min(1),
  CLOUDINARY_CLOUD_NAME: z.string().min(1),
  CLOUDINARY_API_KEY: z.string().min(1),
  CLOUDINARY_API_SECRET: z.string().min(1),
  SSLCZ_STORE_ID: z.string().min(1),
  SSLCZ_STORE_PASSWORD: z.string().min(1),
  SSLCZ_IS_LIVE: z.stringbool().default(false),
  GEMINI_API_KEY: z.string().min(1),
  GEMINI_MODEL: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  ${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(`Invalid environment variables:\n${problems.join("\n")}`);
  }
  return result.data;
}

export const env = parseEnv(process.env);
