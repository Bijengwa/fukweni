import type { Config } from '../config.js';
import { logger } from '../lib/logger.js';

export interface EmailSender {
  /** false when no email service is set up: email can be saved but not verified or used for recovery. */
  readonly enabled: boolean;
  send(to: string, subject: string, text: string): Promise<void>;
}

export function createEmailSender(config: Config): EmailSender {
  if (config.EMAIL_PROVIDER === 'console') {
    // Development only (refused in production by config). Prints the message to the server console.
    return {
      enabled: true,
      async send(to, subject, text) {
        const [name, domain] = to.split('@');
        const code = /\b\d{6}\b/.exec(text)?.[0];
        // Development only. One short line so the code is easy to find in the terminal.
        console.log(`\n>>> CODE ${code ?? '(no code)'}  (email to ${(name ?? '').slice(0, 2)}...@${domain})\n`);
        logger.warn({ subject }, 'DEV EMAIL (not sent). The code is in the >>> CODE line above.');
      },
    };
  }
  return {
    enabled: false,
    async send() {
      throw new Error('No email service is set up');
    },
  };
}

/** n•••@example.com */
export function maskEmail(email: string): string {
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}•••@${domain}`;
}

/** +255 7•• ••• 678 */
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 5)}••• ••${phone.slice(-3)}`;
}
