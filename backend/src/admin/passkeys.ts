import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Deps } from '../lib/deps.js';
import { randomToken } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';

const CHALLENGE_TTL = 300;

interface StoredChallenge {
  challenge: string;
  purpose: 'register' | 'sign_in' | 'step_up';
  userId?: string;
  inviteId?: string;
}

async function storeChallenge(deps: Deps, value: StoredChallenge): Promise<string> {
  const id = randomToken(16);
  await deps.redis.set(`webauthn:${id}`, JSON.stringify(value), 'EX', CHALLENGE_TTL);
  return id;
}

/** Each challenge can be used once. */
async function takeChallenge(deps: Deps, id: string, purpose: StoredChallenge['purpose']): Promise<StoredChallenge> {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(id)) throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  const raw = await deps.redis.getdel(`webauthn:${id}`);
  const value = raw ? (JSON.parse(raw) as StoredChallenge) : null;
  if (!value || value.purpose !== purpose) throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  return value;
}

export async function registrationOptions(deps: Deps, user: { id: string; name: string | null; phone: string }, inviteId?: string) {
  const existing = await deps.db('webauthn_credentials').where({ user_id: user.id }).select('id', 'transports');
  const options = await generateRegistrationOptions({
    rpName: deps.config.WEBAUTHN_RP_NAME,
    rpID: deps.config.WEBAUTHN_RP_ID,
    userName: user.phone,
    userDisplayName: user.name ?? user.phone,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const challengeId = await storeChallenge(deps, { challenge: options.challenge, purpose: 'register', userId: user.id, inviteId });
  return { challengeId, options };
}

export async function verifyRegistration(
  deps: Deps,
  challengeId: string,
  response: RegistrationResponseJSON,
  expect: { userId: string; inviteId?: string },
  name: string,
) {
  const stored = await takeChallenge(deps, challengeId, 'register');
  if (stored.userId !== expect.userId || stored.inviteId !== expect.inviteId) {
    throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  }
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: stored.challenge,
    expectedOrigin: deps.config.ADMIN_ORIGIN,
    expectedRPID: deps.config.WEBAUTHN_RP_ID,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  const info = result.registrationInfo;
  await deps.db('webauthn_credentials').insert({
    id: info.credential.id,
    user_id: expect.userId,
    public_key: Buffer.from(info.credential.publicKey),
    counter: info.credential.counter,
    transports: info.credential.transports ?? [],
    device_type: info.credentialDeviceType,
    backed_up: info.credentialBackedUp,
    name: name.slice(0, 60),
  });
}

/** Sign-in options use discoverable passkeys, so no user name is typed. Step-up limits to the signed-in staff. */
export async function authenticationOptions(deps: Deps, purpose: 'sign_in' | 'step_up', userId?: string) {
  const allow = userId
    ? await deps.db('webauthn_credentials').where({ user_id: userId }).select('id', 'transports')
    : [];
  const options = await generateAuthenticationOptions({
    rpID: deps.config.WEBAUTHN_RP_ID,
    userVerification: 'required',
    allowCredentials: allow.map((c) => ({ id: c.id, transports: c.transports })),
  });
  const challengeId = await storeChallenge(deps, { challenge: options.challenge, purpose, userId });
  return { challengeId, options };
}

/** Returns the user id the passkey belongs to. */
export async function verifyAuthentication(
  deps: Deps,
  challengeId: string,
  response: AuthenticationResponseJSON,
  purpose: 'sign_in' | 'step_up',
): Promise<string> {
  const stored = await takeChallenge(deps, challengeId, purpose);
  const cred = await deps.db('webauthn_credentials').where({ id: String(response?.id ?? '') }).first();
  if (!cred || (stored.userId && stored.userId !== cred.user_id)) {
    throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  }
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: stored.challenge,
    expectedOrigin: deps.config.ADMIN_ORIGIN,
    expectedRPID: deps.config.WEBAUTHN_RP_ID,
    credential: { id: cred.id, publicKey: new Uint8Array(cred.public_key), counter: Number(cred.counter), transports: cred.transports },
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
  await deps.db('webauthn_credentials')
    .where({ id: cred.id })
    .update({ counter: result.authenticationInfo.newCounter, last_used_at: new Date() });
  return cred.user_id;
}
