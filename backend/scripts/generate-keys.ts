// Prints new secrets for .env. Run: npm run keys:generate
import { randomBytes } from 'node:crypto';
import { generateSigningJwk } from '../src/auth/tokens.js';

const kid = `k${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
const jwk = await generateSigningJwk(kid);
console.log(`OTP_PEPPER=${randomBytes(32).toString('base64')}`);
console.log(`PHONE_HASH_KEY=${randomBytes(32).toString('base64')}`);
console.log(`DATA_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);
console.log(`ACCESS_TOKEN_JWKS='${JSON.stringify([jwk])}'`);
