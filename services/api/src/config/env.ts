import { z } from '@sarfaesi/validation';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

/** Parses "k1:base64key,k2:base64key" into a key ring of 32-byte AES keys. */
const keyRing = z.string().transform((value, ctx) => {
  const ring = new Map<string, Buffer>();
  for (const entry of value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [id, b64] = entry.split(':');
    const key = b64 ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
    if (!id || key.length !== 32) {
      ctx.addIssue({ code: 'custom', message: `Key "${id ?? ''}" must be id:<32 bytes base64>` });
      return z.NEVER;
    }
    ring.set(id, key);
  }
  return ring;
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3001),
    APP_VERSION: z.string().default('0.1.0'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000,http://localhost:3002')
      .transform((s) =>
        s
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),

    DATABASE_URL: z.string().min(1),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(10),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ISSUER: z.string().default('sarfaesione.com'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),

    OTP_HMAC_SECRET: z.string().min(32, 'OTP_HMAC_SECRET must be at least 32 characters'),
    OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
    OTP_MAX_PER_WINDOW: z.coerce.number().int().min(1).default(3),
    OTP_WINDOW_MINUTES: z.coerce.number().int().min(1).default(10),
    /** Returns the OTP in the API response. Development and test only. */
    OTP_DEV_ECHO: bool,

    FIELD_ENCRYPTION_KEYS: keyRing,
    FIELD_ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),

    SMS_DRIVER: z.enum(['console']).default('console'),
    QUEUE_DRIVER: z.enum(['local', 'sqs']).default('local'),
    AWS_REGION: z.string().default('ap-south-1'),
    SQS_QUEUE_URL: z.string().optional(),
    PRIVACY_NOTICE_VERSION: z.string().default('2026-12'),

    /** AI provider for document classification and extraction (ADR-010). */
    AI_DRIVER: z.enum(['none', 'anthropic']).default('none'),
    AI_MODEL: z.string().default('claude-opus-5-5'),

    /**
     * Connectors an operator has switched on, comma separated (e.g. "auction-platforms/baanknet").
     * A connector also needs recorded permission in code before it can run; see integrations/registry.ts.
     */
    INGESTION_ENABLED_CONNECTORS: z
      .string()
      .default('')
      .transform(
        (s) =>
          new Set(
            s
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean),
          ),
      ),
    DOCUMENT_STORE_DRIVER: z.enum(['local', 's3']).default('local'),
    DOCUMENT_STORE_DIR: z.string().default('.data/source-documents'),
    SOURCE_DOCUMENTS_BUCKET: z.string().optional(),
    SOURCE_DOCUMENTS_KMS_KEY_ID: z.string().optional(),
    OCR_DRIVER: z.enum(['none', 'textract']).default('none'),
  })
  .superRefine((env, ctx) => {
    const strict = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
    if (strict && env.OTP_DEV_ECHO) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_DEV_ECHO'],
        message: 'OTP_DEV_ECHO is not allowed in staging or production',
      });
    }
    if (strict && env.SMS_DRIVER === 'console') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_DRIVER'],
        message: 'A real SMS provider is required in staging or production',
      });
    }
    if (strict && env.DOCUMENT_STORE_DRIVER === 'local') {
      ctx.addIssue({
        code: 'custom',
        path: ['DOCUMENT_STORE_DRIVER'],
        message: 'Source documents must go to S3 in staging or production',
      });
    }
    if (
      (env.DOCUMENT_STORE_DRIVER === 's3' || env.OCR_DRIVER === 'textract') &&
      !env.SOURCE_DOCUMENTS_BUCKET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SOURCE_DOCUMENTS_BUCKET'],
        message: 'SOURCE_DOCUMENTS_BUCKET is required for S3 storage and Textract OCR',
      });
    }
    if (env.OCR_DRIVER === 'textract' && env.DOCUMENT_STORE_DRIVER !== 's3') {
      ctx.addIssue({
        code: 'custom',
        path: ['OCR_DRIVER'],
        message: 'Textract reads PDFs from S3, so it needs DOCUMENT_STORE_DRIVER=s3',
      });
    }
    if (env.QUEUE_DRIVER === 'sqs' && !env.SQS_QUEUE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SQS_QUEUE_URL'],
        message: 'SQS_QUEUE_URL is required when QUEUE_DRIVER=sqs',
      });
    }
    if (!env.FIELD_ENCRYPTION_KEYS.has(env.FIELD_ENCRYPTION_ACTIVE_KEY_ID)) {
      ctx.addIssue({
        code: 'custom',
        path: ['FIELD_ENCRYPTION_ACTIVE_KEY_ID'],
        message: 'Active key id is not in FIELD_ENCRYPTION_KEYS',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
