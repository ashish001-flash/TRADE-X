import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(repoRoot, '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  CLIENT_URL: z.string().url('CLIENT_URL must be a valid URL'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  GATEWAY_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  ENGINE_SWEEP_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  SIMULATOR_TICK_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(1024).max(10_485_760).default(65536),
  WS_MAX_SYMBOLS_PER_CLIENT: z.coerce.number().int().min(1).max(200).default(50),
  ALLOW_LOADTEST_ORIGIN: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

let cachedConfig = null;

export function loadConfig(overrides = {}) {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return Object.freeze(parsed.data);
}

export function getConfig() {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
  }
  return cachedConfig;
}
