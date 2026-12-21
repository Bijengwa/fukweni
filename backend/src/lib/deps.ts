import knexFactory, { type Knex } from 'knex';
import { Redis } from 'ioredis';
import { dbConnection, type Config } from '../config.js';
import { createTokenService, type TokenService } from '../auth/tokens.js';
import { createSmsSender, type SmsSender } from '../auth/sms.js';
import { createBotCheck, type BotCheck } from '../auth/botCheck.js';
import { createEmailSender, type EmailSender } from '../auth/email.js';
import { createScanner, type Scanner } from '../uploads/service.js';
import { createObjectStore, type ObjectStore } from '../uploads/objectStore.js';

// Everything the app needs, built once and passed in, so tests can swap parts.
export interface Deps {
  config: Config;
  db: Knex;
  redis: Redis;
  tokens: TokenService;
  sms: SmsSender;
  botCheck: BotCheck;
  email: EmailSender;
  scanner: Scanner;
  /** null = files stay on this server's disk (STORAGE_DRIVER=local). */
  objectStore: ObjectStore | null;
}

export async function createDeps(config: Config, overrides: Partial<Deps> = {}): Promise<Deps> {
  const db =
    overrides.db ??
    knexFactory({ client: 'pg', connection: dbConnection(config), pool: { min: 0, max: 20 } });
  const redis =
    overrides.redis ?? new Redis(config.REDIS_URL, { keyPrefix: config.REDIS_KEY_PREFIX, maxRetriesPerRequest: 2 });
  return {
    config,
    db,
    redis,
    tokens: overrides.tokens ?? (await createTokenService(config)),
    sms: overrides.sms ?? createSmsSender(config),
    botCheck: overrides.botCheck ?? createBotCheck(config),
    email: overrides.email ?? createEmailSender(config),
    scanner: overrides.scanner ?? createScanner(config),
    objectStore: overrides.objectStore !== undefined ? overrides.objectStore : createObjectStore(config),
  };
}
