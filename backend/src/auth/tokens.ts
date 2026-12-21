import { SignJWT, jwtVerify, generateKeyPair, exportJWK, importJWK, type JWK, type CryptoKey } from 'jose';
import type { Config } from '../config.js';

export const ACCESS_TOKEN_SECONDS = 10 * 60;
const ALG = 'EdDSA';

export interface AccessClaims {
  sub: string; // user id
  sid: string; // session id
  stg: string; // account stage
  aud: string; // 'fukweni-app' or 'fukweni-admin'
}

export interface TokenService {
  sign(claims: AccessClaims): Promise<string>;
  verify(token: string, audience: string): Promise<AccessClaims>;
}

interface KeyEntry {
  kid: string;
  privateKey?: CryptoKey;
  publicKey: CryptoKey;
}

/**
 * Short access tokens signed with Ed25519. ACCESS_TOKEN_JWKS holds a JSON array of private JWKs with `kid`.
 * The first key signs; all keys verify, so keys can rotate without signing everyone out.
 * In development and test, a key is generated at start-up.
 */
export async function createTokenService(config: Config): Promise<TokenService> {
  const keys: KeyEntry[] = [];
  if (config.ACCESS_TOKEN_JWKS) {
    const jwks = JSON.parse(config.ACCESS_TOKEN_JWKS) as JWK[];
    for (const jwk of jwks) {
      if (!jwk.kid || jwk.crv !== 'Ed25519') throw new Error('ACCESS_TOKEN_JWKS entries need kid and crv Ed25519');
      const { d, ...pub } = jwk;
      keys.push({
        kid: jwk.kid,
        privateKey: d ? ((await importJWK({ ...jwk, alg: ALG }, ALG)) as CryptoKey) : undefined,
        publicKey: (await importJWK({ ...pub, alg: ALG }, ALG)) as CryptoKey,
      });
    }
  } else {
    if (config.NODE_ENV === 'production') throw new Error('ACCESS_TOKEN_JWKS missing');
    const pair = await generateKeyPair(ALG, { crv: 'Ed25519', extractable: true });
    keys.push({ kid: 'dev', privateKey: pair.privateKey, publicKey: pair.publicKey });
  }
  const signer = keys[0];
  if (!signer?.privateKey) throw new Error('The first access token key must be a private key');

  return {
    async sign(claims) {
      return new SignJWT({ sid: claims.sid, stg: claims.stg })
        .setProtectedHeader({ alg: ALG, kid: signer.kid, typ: 'at+jwt' })
        .setSubject(claims.sub)
        .setIssuer(config.TOKEN_ISSUER)
        .setAudience(claims.aud)
        .setIssuedAt()
        .setExpirationTime(`${ACCESS_TOKEN_SECONDS}s`)
        .sign(signer.privateKey!);
    },
    async verify(token, audience) {
      const { payload } = await jwtVerify(
        token,
        async (header) => {
          const key = keys.find((k) => k.kid === header.kid);
          if (!key) throw new Error('unknown key');
          return key.publicKey;
        },
        { algorithms: [ALG], issuer: config.TOKEN_ISSUER, audience, typ: 'at+jwt' },
      );
      if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string' || typeof payload.stg !== 'string') {
        throw new Error('bad claims');
      }
      return { sub: payload.sub, sid: payload.sid, stg: payload.stg, aud: audience };
    },
  };
}

/** Used by scripts/generate-keys.ts */
export async function generateSigningJwk(kid: string): Promise<JWK> {
  const pair = await generateKeyPair(ALG, { crv: 'Ed25519', extractable: true });
  return { ...(await exportJWK(pair.privateKey)), kid, alg: ALG };
}
