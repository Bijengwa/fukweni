import type { Request } from 'express';
import type { Config } from '../config.js';
import { logger } from '../lib/logger.js';

export interface BotCheck {
  verify(req: Request): Promise<boolean>;
}

/**
 * Web (X-Client: web): Cloudflare Turnstile token in the X-Bot-Token header. Required in production.
 * Mobile: Play Integrity / App Attest. That needs the Google Play Console and Apple developer accounts,
 * so until it is set up, mobile relies on the per-device, per-IP, per-phone limits and the daily SMS budget.
 */
export function createBotCheck(config: Config): BotCheck {
  if (config.MOBILE_ATTESTATION === 'enforce') {
    throw new Error('MOBILE_ATTESTATION=enforce needs the Play Integrity / App Attest verifier, which is not set up yet');
  }
  if (config.NODE_ENV === 'production') {
    logger.warn('Mobile app attestation is OFF. Set it up before public launch (see backend/README.md).');
  }
  return {
    async verify(req) {
      const isWeb = req.get('x-client') === 'web';
      if (!isWeb || config.BOT_CHECK_MODE === 'off') return true;
      const token = req.get('x-bot-token');
      if (!token || token.length > 2048) return false;
      try {
        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret: config.TURNSTILE_SECRET ?? '', response: token, remoteip: req.ip ?? '' }),
          signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { success?: boolean };
        return data.success === true;
      } catch {
        return false;
      }
    },
  };
}
