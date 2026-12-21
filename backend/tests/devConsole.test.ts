import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { DEV_CODES_FILE, devCode, devNote } from '../src/lib/devConsole.js';

describe('development code panel', () => {
  it('prints and saves nothing outside development (tests, production)', () => {
    for (const env of ['test', 'production']) {
      const old = process.env.NODE_ENV;
      process.env.NODE_ENV = env;
      const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const before = fs.existsSync(DEV_CODES_FILE) ? fs.statSync(DEV_CODES_FILE).size : -1;
      devCode({ channel: 'EMAIL', to: 'a@example.com', code: '123456', what: 'x' });
      devNote('x', 'y');
      expect(spy).not.toHaveBeenCalled();
      expect(fs.existsSync(DEV_CODES_FILE) ? fs.statSync(DEV_CODES_FILE).size : -1).toBe(before);
      spy.mockRestore();
      process.env.NODE_ENV = old;
    }
  });
});
