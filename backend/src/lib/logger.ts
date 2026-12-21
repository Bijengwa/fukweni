import { createRequire } from 'node:module';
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

// While developing: coloured, one readable line per log (set LOG_FORMAT=json to turn it off).
// Production, tests and anything else keep plain JSON, which log tools can read.
function prettyAvailable(): boolean {
  if ((process.env.NODE_ENV ?? 'development') !== 'development' || process.env.LOG_FORMAT === 'json') return false;
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    console.log('Tip: run "npm install" to get readable logs (pino-pretty is not installed yet).');
    return false;
  }
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: { paths: redactPaths, censor: '[hidden]' },
  ...(prettyAvailable()
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'HH:MM:ss', singleLine: true, ignore: 'pid,hostname,req,res,responseTime,userId', messageFormat: '{msg}{if responseTime} ({responseTime} ms){end}' },
        },
      }
    : {}),
});
