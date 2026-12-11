import { z } from 'zod';

const envSchema = z.object({
  SEPTA_SUBMISSIONS_ENABLED: z.literal('true'),
  SEPTA_CONSENT_VERSION: z.string().min(1).max(100),
  SEPTA_ALLOWED_ORIGINS: z.string().min(1).transform(value => value.split(',').map(origin => origin.trim()))
    .refine(origins => origins.every(origin => URL.canParse(origin) && new URL(origin).origin === origin &&
      (origin.startsWith('https://') || new URL(origin).hostname === 'localhost' || new URL(origin).hostname === '127.0.0.1'))),
  SEPTA_SECURITY_SECRET: z.string().min(32),
  SUPABASE_URL: z.url({ protocol: /^https?$/ }),
  SUPABASE_SERVER_KEY: z.string().min(1),
  SEPTA_CV_BUCKET: z.literal('septa-cv-quarantine').default('septa-cv-quarantine'),
  TURNSTILE_SITE_KEY: z.string().min(1),
  TURNSTILE_SECRET: z.string().min(1),
  SEPTA_RATE_LIMIT: z.coerce.number().int().min(1).max(100).default(20),
  SEPTA_RATE_WINDOW_SECONDS: z.coerce.number().int().min(10).max(3600).default(600),
  SEPTA_UPLOAD_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600)
});

export function configuration(env: NodeJS.ProcessEnv) {
  const result = envSchema.safeParse(env);
  if (!result.success || env.VERCEL_ENV === 'production' && (
    env.SEPTA_PRODUCTION_APPROVED !== 'true' ||
    !result.data.SUPABASE_URL.startsWith('https://') ||
    result.data.SEPTA_ALLOWED_ORIGINS.some(origin => !origin.startsWith('https://')) ||
    /^(1x0{10}|2x0{10}|3x0{10})/.test(result.data.TURNSTILE_SITE_KEY) ||
    /^(1x0{10}|2x0{10}|3x0{10})/.test(result.data.TURNSTILE_SECRET)
  )) return null;
  return result.data;
}

export type Configuration = NonNullable<ReturnType<typeof configuration>>;
