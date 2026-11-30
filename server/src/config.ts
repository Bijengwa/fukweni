import 'dotenv/config';

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

function required(name: string, devFallback?: string): string {
  const v = process.env[name];
  if (v) return v;
  if (process.env.NODE_ENV !== 'production' && devFallback !== undefined) return devFallback;
  throw new Error(`Missing environment variable ${name}`);
}

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  /** Fixed by AGENTS.md: API runs on 3201. */
  port: num('PORT', 3201),
  databaseUrl: required('DATABASE_URL', 'postgres://postgres@localhost:5432/fukweni'),

  /** Secrets. Long random strings in production. */
  jwtSecret: required('JWT_SECRET', 'dev-only-jwt-secret-change-me'),
  otpSecret: required('OTP_SECRET', 'dev-only-otp-secret-change-me'),

  accessTokenMinutes: num('ACCESS_TOKEN_MINUTES', 15),
  refreshTokenDays: num('REFRESH_TOKEN_DAYS', 60),

  otp: {
    length: 6,
    ttlSeconds: num('OTP_TTL_SECONDS', 300),
    maxAttempts: num('OTP_MAX_ATTEMPTS', 5),
    resendCooldownSeconds: num('OTP_RESEND_COOLDOWN_SECONDS', 60),
    perPhonePerHour: num('OTP_PER_PHONE_PER_HOUR', 5),
    perPhonePerDay: num('OTP_PER_PHONE_PER_DAY', 10),
    perDevicePerDay: num('OTP_PER_DEVICE_PER_DAY', 10),
    perIpPerHour: num('OTP_PER_IP_PER_HOUR', 30),
  },

  /** After this many days without login, OTP alone is not enough. */
  dormantDays: num('DORMANT_DAYS', 180),
  identityMaxAttempts: 3,
  identityTtlSeconds: 600,

  inviteDays: num('INVITE_DAYS', 14),

  /** 'invite' during the pilot: only platform admins and org admins add churches. 'open' later. */
  registrationMode: (process.env.REGISTRATION_MODE ?? 'invite') as 'invite' | 'open',

  sms: {
    /** 'console' prints codes to the log (development). 'africastalking' sends real SMS. */
    provider: (process.env.SMS_PROVIDER ?? 'console') as 'console' | 'africastalking',
    atUsername: process.env.AT_USERNAME ?? 'sandbox',
    atApiKey: process.env.AT_API_KEY ?? '',
    atSenderId: process.env.AT_SENDER_ID || undefined,
  },

  /** Number of proxies in front of the API (for correct client IPs). */
  trustProxy: num('TRUST_PROXY', 0),
} as const;

if (config.env === 'production') {
  for (const [k, v] of [
    ['JWT_SECRET', config.jwtSecret],
    ['OTP_SECRET', config.otpSecret],
  ] as const) {
    if (v.startsWith('dev-only') || v.length < 32) throw new Error(`${k} must be a long random secret in production`);
  }
  if (config.sms.provider === 'console') throw new Error('SMS_PROVIDER=console is not allowed in production');
}
