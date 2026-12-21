import { pino } from 'pino';

// Never log phone numbers, codes, tokens or cookies.
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-bot-token"]',
  'res.headers["set-cookie"]',
  '*.phone',
  '*.phoneNumber',
  '*.code',
  '*.sessionToken',
  '*.accessToken',
  '*.token',
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: { paths: redactPaths, censor: '[hidden]' },
});
