import type { Config } from '../config.js';
import { devCode } from '../lib/devConsole.js';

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
        // Development only: shown in a clear box and saved in dev-codes.log (see lib/devConsole.ts).
        devCode({ channel: 'EMAIL', to, code: /\b\d{6}\b/.exec(text)?.[0], what: subject });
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
