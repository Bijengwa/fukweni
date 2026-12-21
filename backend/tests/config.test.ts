import { describe, expect, it } from 'vitest';
import { dbConnection, loadConfig } from '../src/config.js';

const secrets = {
  OTP_PEPPER: 'x'.repeat(40),
  PHONE_HASH_KEY: 'y'.repeat(40),
  DATA_ENCRYPTION_KEY: 'z'.repeat(44),
};

describe('database settings', () => {
  it('builds the connection from separate DB_* lines, any password characters', () => {
    const c = loadConfig({ ...secrets, DB_NAME: 'fukweni', DB_USER: 'postgres', DB_PASSWORD: 'p@ss:w/rd#1' });
    expect(dbConnection(c)).toEqual({ host: 'localhost', port: 5432, database: 'fukweni', user: 'postgres', password: 'p@ss:w/rd#1' });
  });

  it('uses DATABASE_URL when it is set', () => {
    const c = loadConfig({ ...secrets, DATABASE_URL: 'postgres://u:p@db:5432/x', DB_NAME: 'ignored', DB_USER: 'ignored' });
    expect(dbConnection(c)).toBe('postgres://u:p@db:5432/x');
  });

  it('treats empty lines as not set and explains what is missing', () => {
    expect(() => loadConfig({ ...secrets, DATABASE_URL: '', DB_NAME: '', DB_USER: '' })).toThrow(/DB_NAME, DB_USER and DB_PASSWORD/);
  });

  it('refuses a weak database password in production', () => {
    expect(() =>
      loadConfig({ ...secrets, NODE_ENV: 'production', DB_NAME: 'fukweni', DB_USER: 'app', DB_PASSWORD: 'short' }),
    ).toThrow(/DB_PASSWORD must be a real password/);
  });
});
