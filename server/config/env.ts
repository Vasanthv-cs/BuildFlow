import 'dotenv/config';

function required(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required env var: ${name}`);
  return val;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

const DEV_JWT_DEFAULT = 'dev-secret-change-me';
const DEV_COOKIE_DEFAULT = 'cookie-secret-change-me';

export const env = {
  NODE_ENV: optional('NODE_ENV', 'development'),
  PORT: parseInt(optional('PORT', '4000'), 10),
  DATABASE_URL: optional('DATABASE_URL', ''),          // set in .env
  JWT_SECRET: optional('JWT_SECRET', DEV_JWT_DEFAULT),
  JWT_EXPIRES_IN: optional('JWT_EXPIRES_IN', '7d'),
  COOKIE_SECRET: optional('COOKIE_SECRET', DEV_COOKIE_DEFAULT),
  CORS_ORIGIN: optional('CORS_ORIGIN', 'http://localhost:3000'),
  // Supabase object storage
  SUPABASE_URL: optional('SUPABASE_URL', ''),
  SUPABASE_SERVICE_KEY: optional('SUPABASE_SERVICE_KEY', ''),
  SUPABASE_BUCKET: optional('SUPABASE_BUCKET', 'buildflow-docs'),
} as const;

if (env.NODE_ENV === 'production') {
  if (!env.DATABASE_URL) {
    throw new Error('[Security] DATABASE_URL must be configured in production.');
  }
  if (!env.JWT_SECRET || env.JWT_SECRET === DEV_JWT_DEFAULT || env.JWT_SECRET.length < 32) {
    throw new Error('[Security] JWT_SECRET must be a strong secret (>= 32 chars) in production.');
  }
  if (!env.COOKIE_SECRET || env.COOKIE_SECRET === DEV_COOKIE_DEFAULT || env.COOKIE_SECRET.length < 32) {
    throw new Error('[Security] COOKIE_SECRET must be a strong secret (>= 32 chars) in production.');
  }
}

export type Env = typeof env;
