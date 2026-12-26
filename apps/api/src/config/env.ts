import { z } from "zod";
import * as dotenv from "dotenv";

dotenv.config();

/** Treats an empty variable, as compose files often pass, as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(4000),
  /** Comma-separated browser origins allowed on top of the built-in ones */
  ALLOW_ORIGINS: z.string().default(""),
  FRONTEND_URL: z.string().optional(),
  /** Number of proxies in front of the API. Defaults to 1 in production, else 0 */
  TRUST_PROXY_HOPS: optional(z.coerce.number().int().min(0)),

  DATABASE_URL: z.string().url(),
  /** TLS to the database. Defaults to off for localhost and "verify" otherwise */
  DATABASE_SSL: optional(z.enum(["verify", "no-verify", "disable"])),
  /** PEM text of a CA to trust when verifying. Newlines may be escaped as \\n */
  DATABASE_SSL_CA: optional(z.string()),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),

  //Clerk
  CLERK_PUBLISHABLE_KEY: z.string().min(1),
  CLERK_SECRET_KEY: z.string().min(1),
  CLERK_WEBHOOK_SECRET: z.string().min(1),

  //AWS
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_REGION: z.string().default("us-east-1"),
  AWS_S3_BUCKET: z.string().min(1),
  // Optional: Endpoint is needed if you use Cloudflare R2 or MinIO instead of AWS
  AWS_S3_ENDPOINT: z.string().url().optional(),

  //Gemini && Pinecone
  GEMINI_API_KEY: z.string().min(1),
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  /** Answers when the chat model is overloaded. Empty means no backup */
  GEMINI_CHAT_BACKUP_MODEL: z.string().default("gemini-3.1-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),
  // Must equal the dimension of the Pinecone index
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),
  PINECONE_API_KEY: z.string().min(1),
  PINECONE_INDEX: z.string().default("docusense"),
});

const _env = envSchema.safeParse(process.env);

if (!_env.success) {
  console.error("Invalid environment variables", _env.error.format());
  process.exit(1);
}

const isProduction = _env.data.NODE_ENV === "production";

export const env = {
  ..._env.data,
  TRUST_PROXY_HOPS: _env.data.TRUST_PROXY_HOPS ?? (isProduction ? 1 : 0),
};

/** Browser origins that may call the API. */
export const allowedOrigins = [
  isProduction
    ? "https://docusense-web-ten.vercel.app"
    : "http://localhost:3000",
  ...env.ALLOW_ORIGINS.split(","),
  env.FRONTEND_URL ?? "",
]
  .map((origin) => origin.trim())
  .filter(Boolean);
