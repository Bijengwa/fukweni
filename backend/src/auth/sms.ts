import type { Config } from '../config.js';
import { logger } from '../lib/logger.js';

export interface SmsSender {
  send(to: string, message: string): Promise<void>;
}

/** The sign-in SMS, in Swahili, with the anti-scam warning. */
export function otpMessage(code: string): string {
  return `Namba yako ya Fukweni ni ${code}. Usimpe mtu yeyote, hata mtu anayesema ni wa Fukweni.`;
}

export function createSmsSender(config: Config): SmsSender {
  if (config.SMS_PROVIDER === 'africastalking') {
    if (!config.AT_USERNAME || !config.AT_API_KEY) throw new Error('AT_USERNAME and AT_API_KEY are required');
    return africasTalking(config.AT_USERNAME, config.AT_API_KEY, config.SMS_SENDER_ID);
  }
  // Development only (refused in production by config). Prints the message to the server console.
  return {
    async send(to, message) {
      const code = /\b\d{6}\b/.exec(message)?.[0];
      // Development only. One short line so the code is easy to find in the terminal.
      console.log(`\n>>> CODE ${code ?? '(no code)'}  (SMS to ${to.slice(0, 7)}...)\n`);
      logger.warn('DEV SMS (not sent). The code is in the >>> CODE line above.');
    },
  };
}

function africasTalking(username: string, apiKey: string, from: string): SmsSender {
  return {
    async send(to, message) {
      const body = new URLSearchParams({ username, to, message, from });
      const res = await fetch('https://api.africastalking.com/version1/messaging', {
        method: 'POST',
        headers: { apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`SMS provider returned ${res.status}`);
    },
  };
}
