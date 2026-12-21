import 'dotenv/config';
import { z } from 'zod';

// Every setting comes from the environment and is checked at start-up.
// Production refuses to start with unsafe settings.
const csv = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));

// An empty line in .env (DB_NAME=) counts as not set.
const optional = z
  .string()
  .optional()
  .transform((s) => (s && s.trim() !== '' ? s : undefined));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3201),
    // Database: either the separate DB_* lines (easiest, any password works, even with @ or #),
    // or one DATABASE_URL (some hosting companies give only that). DATABASE_URL wins when both are set.
    DATABASE_URL: optional,
    DB_HOST: z.string().default('localhost'),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_NAME: optional,
    DB_USER: optional,
    DB_PASSWORD: optional,
    REDIS_URL: z.string().default('redis://localhost:6379'),
    REDIS_KEY_PREFIX: z.string().default('fukweni:'),
    CORS_ORIGINS: csv,
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // Secrets. OTP_PEPPER and PHONE_HASH_KEY: 32+ random bytes, base64.
    OTP_PEPPER: z.string().min(32),
    PHONE_HASH_KEY: z.string().min(32),
    // Ed25519 private key(s) as JWK JSON array; the first one signs, all of them verify.
    ACCESS_TOKEN_JWKS: z.string().optional(),
    TOKEN_ISSUER: z.string().default('https://api.fukweni.com'),
    ALLOWED_COUNTRIES: z.string().default('TZ').transform((s) => s.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean)),
    SMS_PROVIDER: z.enum(['console', 'africastalking']).default('console'),
    SMS_SENDER_ID: z.string().default('FUKWENI'),
    AT_USERNAME: z.string().optional(),
    AT_API_KEY: z.string().optional(),
    SMS_DAILY_CAP: z.coerce.number().int().positive().default(5000),
    // console = print emails to the server log (development only). none = no email service yet:
    // email is saved but cannot be verified, used to sign in, or used for recovery.
    EMAIL_PROVIDER: z.enum(['console', 'none']).default('console'),
    EMAIL_FROM: z.string().default('Fukweni <no-reply@fukweni.com>'),
    // Checks new passwords against known leaked passwords (only 5 characters of a hash leave the server).
    PASSWORD_BREACH_CHECK: z.enum(['on', 'off']).default('on'),
    BOT_CHECK_MODE: z.enum(['off', 'turnstile']).default('off'),
    TURNSTILE_SECRET: z.string().optional(),
    // Terms and Privacy version, like software: MAJOR.MINOR.PATCH. Raise MAJOR or MINOR when the meaning changes,
    // PATCH for typo fixes. The date the text takes effect is kept separately.
    // An old .env may still hold a date here (the old format): use the current version instead of refusing to start.
    POLICY_VERSION: z.preprocess((v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? undefined : v), z.string().regex(/^\d+\.\d+\.\d+$/, 'POLICY_VERSION must look like 1.1.0').default('1.1.0')),
    POLICY_EFFECTIVE_DATE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'POLICY_EFFECTIVE_DATE must look like 2026-12-21').default('2026-12-21'),
    // Links in SMS and the admin app. Production: https://app.fukweni.com and https://admin.fukweni.com
    WEB_ORIGIN: z.string().default('http://localhost:3202'),
    ADMIN_ORIGIN: z.string().default('http://localhost:3200'),
    // Passkeys: the registrable domain (fukweni.com in production, localhost in development).
    WEBAUTHN_RP_ID: z.string().default('localhost'),
    WEBAUTHN_RP_NAME: z.string().default('Fukweni Admin'),
    // 32 random bytes, base64. Encrypts authenticator app secrets.
    DATA_ENCRYPTION_KEY: z.string().min(40),
    STAFF_INVITE_DELAY_HOURS: z.coerce.number().min(0).default(24),
    // Mobile app attestation (Play Integrity / App Attest). Needs the Google Play and Apple developer accounts.
    MOBILE_ATTESTATION: z.enum(['off', 'enforce']).default('off'),
    // File uploads stay off until you turn them on. Every file is checked by our own rules, then scanned by an antivirus.
    // clamd = ClamAV server (set CLAMD_HOST). builtin = only the EICAR test file: development and tests only.
    UPLOADS_ENABLED: z.enum(['on', 'off']).default('off'),
    MALWARE_SCAN: z.enum(['clamd', 'builtin']).default('builtin'),
    CLAMD_HOST: optional,
    CLAMD_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    UPLOAD_DIR: z.string().default('./uploads-data'),
    UPLOAD_QUOTA_MB: z.coerce.number().int().positive().default(200),
    // Where checked files are kept. local = UPLOAD_DIR on this server. r2 = a private Cloudflare R2 bucket:
    // the app sends the file straight to a quarantine area in the bucket, then the API checks and scans it
    // exactly like a local upload before it is kept. The bucket is never made public.
    STORAGE_DRIVER: z.enum(['local', 'r2']).default('local'),
    R2_ACCOUNT_ID: optional,
    R2_ACCESS_KEY_ID: optional,
    R2_SECRET_ACCESS_KEY: optional,
    R2_BUCKET: optional,
    // Only if the bucket needs a special address (for example an EU jurisdiction bucket).
    R2_ENDPOINT: optional,
    // How long an upload link works, in seconds.
    UPLOAD_URL_TTL_S: z.coerce.number().int().min(60).max(3600).default(600),
  })
  .superRefine((c, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (!c.DATABASE_URL && (!c.DB_NAME || !c.DB_USER)) {
      fail('Database not set: put DB_NAME, DB_USER and DB_PASSWORD in .env (or one DATABASE_URL)');
    }
    if (c.UPLOADS_ENABLED === 'on' && c.MALWARE_SCAN === 'clamd' && !c.CLAMD_HOST) fail('CLAMD_HOST is required when MALWARE_SCAN=clamd');
    if (c.STORAGE_DRIVER === 'r2' && (!c.R2_BUCKET || !c.R2_ACCESS_KEY_ID || !c.R2_SECRET_ACCESS_KEY || (!c.R2_ACCOUNT_ID && !c.R2_ENDPOINT))) {
      fail('STORAGE_DRIVER=r2 needs R2_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET');
    }
    if (c.NODE_ENV !== 'production') return;
    if (c.UPLOADS_ENABLED === 'on' && (c.MALWARE_SCAN !== 'clamd' || !c.CLAMD_HOST)) fail('Uploads in production need MALWARE_SCAN=clamd and CLAMD_HOST (an antivirus server)');
    if (c.DATABASE_URL?.includes('CHANGE_ME')) fail('DATABASE_URL still has CHANGE_ME');
    if (!c.DATABASE_URL && (!c.DB_PASSWORD || c.DB_PASSWORD.length < 16 || c.DB_PASSWORD.includes('CHANGE_ME'))) {
      fail('DB_PASSWORD must be a real password of at least 16 characters in production');
    }
    if (!c.ACCESS_TOKEN_JWKS) fail('ACCESS_TOKEN_JWKS is required in production');
    if (c.EMAIL_PROVIDER === 'console') fail('EMAIL_PROVIDER=console is not allowed in production');
    if (c.PASSWORD_BREACH_CHECK === 'off') fail('PASSWORD_BREACH_CHECK=off is not allowed in production');
    if (c.SMS_PROVIDER === 'console') fail('SMS_PROVIDER=console is not allowed in production');
    if (c.BOT_CHECK_MODE === 'off') fail('BOT_CHECK_MODE=off is not allowed in production');
    if (c.BOT_CHECK_MODE === 'turnstile' && !c.TURNSTILE_SECRET) fail('TURNSTILE_SECRET is required');
    if (c.CORS_ORIGINS.length === 0) fail('CORS_ORIGINS is required in production');
    if (!c.ADMIN_ORIGIN.startsWith('https://') || !c.WEB_ORIGIN.startsWith('https://')) fail('WEB_ORIGIN and ADMIN_ORIGIN must be https');
    if (c.WEBAUTHN_RP_ID === 'localhost') fail('WEBAUTHN_RP_ID must be the real domain');
    if (c.STAFF_INVITE_DELAY_HOURS < 24) fail('STAFF_INVITE_DELAY_HOURS must be at least 24 in production');
    if (!c.CORS_ORIGINS.includes(c.ADMIN_ORIGIN)) fail('CORS_ORIGINS must include ADMIN_ORIGIN');
    if (c.CORS_ORIGINS.some((o) => o === '*' || o.startsWith('http://'))) fail('CORS_ORIGINS must be exact https origins');
  });

export type Config = z.infer<typeof schema>;

/** What Knex needs to reach the database: DATABASE_URL if set, else the separate DB_* settings. */
export function dbConnection(c: Config): string | { host: string; port: number; database?: string; user?: string; password?: string } {
  if (c.DATABASE_URL) return c.DATABASE_URL;
  return { host: c.DB_HOST, port: c.DB_PORT, database: c.DB_NAME, user: c.DB_USER, password: c.DB_PASSWORD };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `- ${i.path.join('.') || 'config'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
