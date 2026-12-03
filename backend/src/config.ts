import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const csv = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

const EnvSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'preview', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(10).default(3),
  DB_SSL: z.enum(['disable', 'require', 'verify-full']).default('verify-full'),
  DB_CA_CERT: z.string().optional(),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_JWT_AUDIENCE: z.string().default('authenticated'),
  SUPABASE_JWT_SECRET: z.string().optional(),
  CORS_ALLOWED_ORIGINS: csv,
  CORS_ALLOWED_ORIGIN_PATTERNS: csv,
  COVER_URL_ALLOWED_HOSTS: csv,
  DEMO_MODE: bool,
  RATE_LIMIT_DISABLED: bool,
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info')
});

export type AppConfig = z.infer<typeof EnvSchema> & {
  isProductionLike: boolean;
};

function isLocalDatabase(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  const cfg = parsed.data;
  const isProductionLike = cfg.APP_ENV === 'production' || cfg.APP_ENV === 'preview';

  // PRD §2.3: demo identity is local-only and must be impossible in production.
  if (cfg.DEMO_MODE) {
    if (isProductionLike) {
      throw new Error('DEMO_MODE cannot be enabled when APP_ENV is production or preview');
    }
    if (!isLocalDatabase(cfg.DATABASE_URL)) {
      throw new Error('DEMO_MODE requires a local database (localhost)');
    }
  }
  if (isProductionLike) {
    if (!cfg.SUPABASE_URL) throw new Error('SUPABASE_URL is required in production/preview');
    if (cfg.DB_SSL === 'disable') throw new Error('DB_SSL=disable is not allowed in production/preview');
    if (cfg.CORS_ALLOWED_ORIGINS.length === 0) {
      throw new Error('CORS_ALLOWED_ORIGINS must list the production frontend origin');
    }
    if (cfg.CORS_ALLOWED_ORIGINS.includes('*')) throw new Error('Wildcard CORS origin is not allowed');
  }
  return { ...cfg, isProductionLike };
}

let cached: AppConfig | undefined;
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
export function setConfigForTests(cfg: AppConfig | undefined): void {
  cached = cfg;
}
