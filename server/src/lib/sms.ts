import { config } from '../config.js';
import { maskPhone } from './phone.js';

export interface SmsSender {
  send(to: string, message: string): Promise<void>;
}

/** Development: prints the message instead of sending it. */
export class ConsoleSms implements SmsSender {
  public sent: { to: string; message: string }[] = [];
  async send(to: string, message: string) {
    this.sent.push({ to, message });
    if (config.env !== 'test') console.log(`[sms] to ${to}: ${message}`);
  }
}

/** Africa's Talking bulk SMS API. */
export class AfricasTalkingSms implements SmsSender {
  async send(to: string, message: string) {
    const sandbox = config.sms.atUsername === 'sandbox';
    const url = sandbox
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging';
    const body = new URLSearchParams({ username: config.sms.atUsername, to, message });
    if (config.sms.atSenderId) body.set('from', config.sms.atSenderId);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apiKey: config.sms.atApiKey,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    if (!res.ok) throw new Error(`SMS to ${maskPhone(to)} failed: HTTP ${res.status}`);
  }
}

export function createSms(): SmsSender {
  return config.sms.provider === 'africastalking' ? new AfricasTalkingSms() : new ConsoleSms();
}
