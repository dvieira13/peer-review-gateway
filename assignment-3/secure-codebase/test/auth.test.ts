/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S1 to S4 and CWE-306: negative and positive tests for bearer-token authentication (alg none, HS256, algorithm outside the allowlist, expired, clock skew, wrong iss/aud, missing claims, unknown kid, wrong key, missing or malformed header), uniform 401 bodies, JWKS caching and one re-fetch on an unknown kid, and fail-fast configuration.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: run by Claude Code with npm test on 2026-11-30; first run failed as expected before the auth code existed (200 instead of 401), all tests pass after the change.
 * Confidence: Medium. The tests pass and cover each listed token attack, but the author has not reviewed them.
 */
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createRemoteKeySource } from '../src/auth/jwt';
import { loadConfig } from '../src/config';
import { MemoryStore } from '../src/store/memoryStore';
import {
  AUDIENCE,
  authHeader,
  BASE,
  FAC1,
  ISSUER,
  makeApp,
  publicJwks,
  RSA_KID,
  rsa,
  signToken,
  STU1,
  testCipher,
  testKeySource,
} from './helpers';

const RUBRICS = `${BASE}/rubrics`;
const b64url = (v: object | string) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const claims = (over: Record<string, unknown> = {}) => ({
  sub: 'fac_001',
  roles: ['faculty_instructor'],
  iss: ISSUER,
  aud: AUDIENCE,
  iat: now(),
  exp: now() + 300,
  ...over,
});

/** Builds a compact JWS by hand with an HMAC signature (the attacker's view; not used by the service). */
function hmacToken(secret: Buffer | string, header: object = { alg: 'HS256', typ: 'JWT', kid: RSA_KID }): string {
  const signingInput = `${b64url(header)}.${b64url(claims())}`;
  return `${signingInput}.${createHmac('sha256', secret).update(signingInput).digest('base64url')}`;
}

const callWith = (authorization: string | undefined) => {
  const req = request(makeApp().app).get(RUBRICS);
  return authorization === undefined ? req : req.set('Authorization', authorization);
};
const bearer = (token: string) => callWith(`Bearer ${token}`);

describe('S1/S2/S3: bearer token verification', () => {
  it('accepts a valid RS256 token and a valid ES256 token', async () => {
    expect((await bearer(await signToken(FAC1))).status).toBe(200);
    expect((await bearer(await signToken(FAC1, { alg: 'ES256' }))).status).toBe(200);
  });

  it('rejects a missing token and malformed Authorization headers', async () => {
    expect((await callWith(undefined)).status).toBe(401);
    for (const h of ['', 'Bearer', 'Bearer ', 'Basic Zm9vOmJhcg==', 'Bearer not.a.jwt', 'bearer x', `Token ${await signToken(FAC1)}`]) {
      expect((await callWith(h)).status, h).toBe(401);
    }
  });

  it('rejects a token with alg "none"', async () => {
    const unsigned = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(claims())}.`;
    expect((await bearer(unsigned)).status).toBe(401);
    const withKid = `${b64url({ alg: 'none', typ: 'JWT', kid: RSA_KID })}.${b64url(claims())}.`;
    expect((await bearer(withKid)).status).toBe(401);
  });

  it('rejects a token signed with HS256, including one keyed with the RSA public key (key confusion)', async () => {
    expect((await bearer(hmacToken(Buffer.from('a-shared-secret-of-sufficient-length!!')))).status).toBe(401);
    const pem = rsa.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    expect((await bearer(hmacToken(pem))).status).toBe(401);
    expect((await bearer(hmacToken(pem, { alg: 'HS512', typ: 'JWT', kid: RSA_KID }))).status).toBe(401);
  });

  it('rejects an asymmetric algorithm that is not in the allowlist (RS512, PS256)', async () => {
    for (const alg of ['RS512', 'PS256'] as const) {
      const t = await new SignJWT({ roles: ['faculty_instructor'] })
        .setProtectedHeader({ alg, kid: RSA_KID })
        .setSubject('fac_001')
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setExpirationTime(now() + 300)
        .sign(rsa.privateKey);
      expect((await bearer(t)).status, alg).toBe(401);
    }
  });

  it('rejects an expired token, but tolerates up to 60 seconds of clock skew', async () => {
    expect((await bearer(await signToken(FAC1, { exp: now() - 120 }))).status).toBe(401);
    expect((await bearer(await signToken(FAC1, { exp: now() - 30 }))).status).toBe(200);
  });

  it('rejects a wrong issuer and a wrong audience', async () => {
    expect((await bearer(await signToken(FAC1, { iss: 'http://evil.example' }))).status).toBe(401);
    expect((await bearer(await signToken(FAC1, { iss: `${ISSUER}/` }))).status).toBe(401);
    expect((await bearer(await signToken(FAC1, { aud: 'another-api' }))).status).toBe(401);
    // aud may be an array that contains the expected audience.
    expect((await bearer(await signToken(FAC1, { aud: ['another-api', AUDIENCE] }))).status).toBe(200);
  });

  it('rejects tokens without exp, sub or a roles array', async () => {
    const noExp = await new SignJWT({ roles: ['faculty_instructor'] })
      .setProtectedHeader({ alg: 'RS256', kid: RSA_KID })
      .setSubject('fac_001')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(rsa.privateKey);
    expect((await bearer(noExp)).status).toBe(401);
    const noSub = await new SignJWT({ roles: ['faculty_instructor'] })
      .setProtectedHeader({ alg: 'RS256', kid: RSA_KID })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime(now() + 300)
      .sign(rsa.privateKey);
    expect((await bearer(noSub)).status).toBe(401);
    expect((await bearer(await signToken(FAC1, { claims: { roles: 'faculty_instructor' } }))).status).toBe(401);
    expect((await bearer(await signToken(FAC1, { claims: { roles: [1] } }))).status).toBe(401);
  });

  it('rejects an unknown kid, a missing kid and a token signed by a different key with a known kid', async () => {
    expect((await bearer(await signToken(FAC1, { kid: 'unknown-kid' }))).status).toBe(401);
    const noKid = await new SignJWT({ roles: ['faculty_instructor'] })
      .setProtectedHeader({ alg: 'RS256' })
      .setSubject('fac_001')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime(now() + 300)
      .sign(rsa.privateKey);
    expect((await bearer(noKid)).status).toBe(401);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const forged = await new SignJWT({ roles: ['admin'] })
      .setProtectedHeader({ alg: 'RS256', kid: RSA_KID })
      .setSubject('fac_001')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime(now() + 300)
      .sign(other.privateKey);
    expect((await bearer(forged)).status).toBe(401);
    // ES256 header pointing at the RSA key's kid.
    expect((await bearer(await signToken(FAC1, { alg: 'ES256', kid: RSA_KID }))).status).toBe(401);
  });

  it('answers every authentication failure with the same generic body', async () => {
    const bodies = await Promise.all([
      callWith(undefined),
      callWith('Basic x'),
      bearer(`${b64url({ alg: 'none' })}.${b64url(claims())}.`),
      bearer(hmacToken('secret')),
      bearer(await signToken(FAC1, { exp: now() - 3600 })),
      bearer(await signToken(FAC1, { aud: 'x' })),
    ]);
    for (const res of bodies) {
      expect(res.status).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect(res.body).toEqual(bodies[0].body);
    }
    expect(JSON.stringify(bodies[0].body)).not.toMatch(/expire|signature|alg|audience|issuer|kid/i);
  });

  it('keeps /health public and protects every API endpoint', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/health')).status).toBe(200);
    for (const [method, url] of [
      ['get', RUBRICS],
      ['post', RUBRICS],
      ['get', `${RUBRICS}/00000000-0000-4000-8000-000000000000`],
      ['put', `${RUBRICS}/00000000-0000-4000-8000-000000000000`],
      ['delete', `${RUBRICS}/00000000-0000-4000-8000-000000000000`],
      ['get', `${BASE}/projects/proj_101/summary`],
      ['get', `${BASE}/projects/proj_101/reviews`],
      ['post', `${BASE}/projects/proj_101/reviews`],
      ['get', `${BASE}/projects/proj_101/reviews/00000000-0000-4000-8000-000000000000`],
      ['put', `${BASE}/projects/proj_101/reviews/00000000-0000-4000-8000-000000000000`],
      ['delete', `${BASE}/projects/proj_101/reviews/00000000-0000-4000-8000-000000000000`],
      ['get', `${BASE}/reports?course_id=CS501`],
    ] as const) {
      expect((await request(app)[method](url)).status, `${method} ${url}`).toBe(401);
    }
  });
});

describe('S1: JWKS key source', () => {
  function servedJwks() {
    const state = { keys: [publicJwks.keys[0]], fetches: 0 };
    const fetchImpl = async () => {
      state.fetches += 1;
      return new Response(JSON.stringify({ keys: state.keys }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    return { state, fetchImpl };
  }
  const appWith = (keySource: ReturnType<typeof createRemoteKeySource>) =>
    createApp({ store: new MemoryStore(), auth: { keySource, issuer: ISSUER, audience: AUDIENCE }, fieldCipher: testCipher });

  it('caches the key set and re-fetches it once when an unknown kid arrives', async () => {
    const { state, fetchImpl } = servedJwks();
    const app = appWith(createRemoteKeySource('https://issuer.invalid/jwks.json', { fetchImpl, cooldownMs: 0 }));
    const rs = `Bearer ${await signToken(FAC1)}`;

    expect((await request(app).get(RUBRICS).set('Authorization', rs)).status).toBe(200);
    expect((await request(app).get(RUBRICS).set('Authorization', rs)).status).toBe(200);
    expect(state.fetches).toBe(1);

    // Key rotation: the issuer now also publishes the ES256 key.
    state.keys = publicJwks.keys;
    const es = `Bearer ${await signToken(FAC1, { alg: 'ES256' })}`;
    expect((await request(app).get(RUBRICS).set('Authorization', es)).status).toBe(200);
    expect(state.fetches).toBe(2);

    // An unknown kid causes exactly one re-fetch and is then rejected.
    const unknown = `Bearer ${await signToken(FAC1, { kid: 'nope' })}`;
    expect((await request(app).get(RUBRICS).set('Authorization', unknown)).status).toBe(401);
    expect(state.fetches).toBe(3);
  });

  it('does not re-fetch on every unknown kid within the cooldown', async () => {
    const { state, fetchImpl } = servedJwks();
    const app = appWith(createRemoteKeySource('https://issuer.invalid/jwks.json', { fetchImpl }));
    expect((await request(app).get(RUBRICS).set(await authHeader(FAC1))).status).toBe(200);
    for (let i = 0; i < 5; i++) {
      const unknown = `Bearer ${await signToken(FAC1, { kid: `nope-${i}` })}`;
      expect((await request(app).get(RUBRICS).set('Authorization', unknown)).status).toBe(401);
    }
    expect(state.fetches).toBe(1);
  });

  it('never accepts a symmetric key published in the key set', async () => {
    const secret = Buffer.from('a-shared-secret-of-sufficient-length!!');
    const { state, fetchImpl } = servedJwks();
    state.keys = [{ kty: 'oct', k: secret.toString('base64url'), kid: 'hmac', alg: 'HS256' } as never];
    const app = appWith(createRemoteKeySource('https://issuer.invalid/jwks.json', { fetchImpl, cooldownMs: 0 }));
    const res = await request(app)
      .get(RUBRICS)
      .set('Authorization', `Bearer ${hmacToken(secret, { alg: 'HS256', typ: 'JWT', kid: 'hmac' })}`);
    expect(res.status).toBe(401);
  });
});

describe('S3: configuration must be present', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const env = {
    DATABASE_URL: 'postgres://user:placeholder@db:5432/prg',
    JWT_JWK_SET_URI: 'http://localhost:9000/.well-known/jwks.json',
    JWT_ISSUER: ISSUER,
    JWT_AUDIENCE: AUDIENCE,
    FIELD_ENCRYPTION_KEY: key,
  };

  it('loads a complete configuration', () => {
    const cfg = loadConfig(env);
    expect(cfg.jwt).toEqual({ jwksUri: env.JWT_JWK_SET_URI, issuer: ISSUER, audience: AUDIENCE });
    expect(cfg.fieldKey).toHaveLength(32);
  });

  it('refuses to start without JWT_JWK_SET_URI, JWT_ISSUER, JWT_AUDIENCE or FIELD_ENCRYPTION_KEY', () => {
    for (const name of ['JWT_JWK_SET_URI', 'JWT_ISSUER', 'JWT_AUDIENCE', 'FIELD_ENCRYPTION_KEY', 'DATABASE_URL']) {
      expect(() => loadConfig({ ...env, [name]: undefined }), name).toThrow(name);
      expect(() => loadConfig({ ...env, [name]: '  ' }), name).toThrow(name);
    }
  });

  it('refuses a field key that is not exactly 32 bytes of base64, without echoing it', () => {
    for (const bad of [Buffer.alloc(16).toString('base64'), Buffer.alloc(33).toString('base64'), 'not base64 !!', 'c2hvcnQ']) {
      let message = '';
      try {
        loadConfig({ ...env, FIELD_ENCRYPTION_KEY: bad });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toContain('FIELD_ENCRYPTION_KEY');
      expect(message).not.toContain(bad);
    }
  });

  it('refuses to build the app with an empty issuer or audience', () => {
    const store = new MemoryStore();
    for (const auth of [
      { keySource: testKeySource, issuer: '', audience: AUDIENCE },
      { keySource: testKeySource, issuer: ISSUER, audience: '' },
    ]) {
      expect(() => createApp({ store, auth, fieldCipher: testCipher })).toThrow();
    }
  });
});

describe('S4: identity comes only from the token', () => {
  it('ignores identity headers and query parameters', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .post(`${RUBRICS}?sub=adm_001&roles=admin`)
      .set(await authHeader(STU1))
      .set('X-User-Id', 'adm_001')
      .set('X-Roles', 'admin')
      .send({});
    expect(res.status).toBe(403);
  });
});
