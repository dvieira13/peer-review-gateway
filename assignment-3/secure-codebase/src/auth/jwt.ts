/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S1 to S4 and CWE-306: bearer-token authentication with the maintained jose library. One explicit algorithm allowlist (RS256, ES256), keys from a cached JWKS selected by kid with one re-fetch on an unknown kid, exp/iss/aud/sub required with 60 s clock skew, only public RSA/EC keys accepted, identity and roles taken only from the verified sub and roles claims, and one generic 401 for every failure.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/auth.test.ts (alg none, HS256 and key confusion, RS512/PS256, expiry and skew, iss/aud, missing claims, unknown/missing kid, forged key, JWKS caching and re-fetch, symmetric JWK) and by every integration test; npm test run by Claude Code on 2026-11-30 passed. Not tested against the real mock issuer.
 * Confidence: Medium-high. All verification is done by jose; the remote JWKS path was tested with an injected fetch, not over the network.
 */
import type { KeyObject } from 'node:crypto';
import type { RequestHandler } from 'express';
import {
  createRemoteJWKSet,
  customFetch,
  jwtVerify,
  type FetchImplementation,
  type JWTPayload,
  type JWTVerifyGetKey,
  type RemoteJWKSetOptions,
} from 'jose';
import { unauthorized } from '../errors';

/** S2: the only accepted signature algorithms. Everything else, including "none" and HS*, is rejected. */
export const ALLOWED_ALGORITHMS = ['RS256', 'ES256'] as const;
export type AllowedAlgorithm = (typeof ALLOWED_ALGORITHMS)[number];

/** S3: maximum accepted clock skew for exp (and nbf/iat), in seconds. */
export const CLOCK_SKEW_SECONDS = 60;

/** The roles this service knows. Any other role string in a token grants nothing (deny by default). */
export const ROLES = ['admin', 'faculty_instructor', 'student_peer'] as const;
export type Role = (typeof ROLES)[number];

/** The verified caller, built only from the token's sub and roles claims (S4). */
export interface Principal {
  sub: string;
  roles: readonly Role[];
}

export type KeySource = JWTVerifyGetKey;

export interface AuthConfig {
  keySource: KeySource;
  issuer: string;
  audience: string;
}

export interface RemoteKeySourceOptions {
  /** Test hook: replaces the HTTP fetch used to download the key set. */
  fetchImpl?: FetchImplementation;
  /** Minimum time between two re-fetches triggered by unknown kids (default 30 s). */
  cooldownMs?: number;
  /** Maximum age of the cached key set before it is refreshed (default 10 min). */
  cacheMaxAgeMs?: number;
  /** Timeout of one key set download (default 5 s). */
  timeoutMs?: number;
}

/**
 * S1: key source backed by the JWKS at JWT_JWK_SET_URI. jose caches the set, selects the key by
 * the token's kid, and re-fetches the set once when no key matches (at most once per cooldown).
 */
export function createRemoteKeySource(uri: string, options: RemoteKeySourceOptions = {}): KeySource {
  const jwksOptions: RemoteJWKSetOptions = {
    cooldownDuration: options.cooldownMs ?? 30_000,
    cacheMaxAge: options.cacheMaxAgeMs ?? 600_000,
    timeoutDuration: options.timeoutMs ?? 5_000,
  };
  if (options.fetchImpl) jwksOptions[customFetch] = options.fetchImpl;
  return createRemoteJWKSet(new URL(uri), jwksOptions);
}

/** The key type each allowed algorithm must use, decided here and never by the token. */
const EXPECTED_KEY: Record<AllowedAlgorithm, { webCrypto: string; keyObject: string }> = {
  RS256: { webCrypto: 'RSASSA-PKCS1-v1_5', keyObject: 'rsa' },
  ES256: { webCrypto: 'ECDSA', keyObject: 'ec' },
};

const isAllowedAlgorithm = (alg: unknown): alg is AllowedAlgorithm =>
  typeof alg === 'string' && (ALLOWED_ALGORITHMS as readonly string[]).includes(alg);

/** S2: only a public RSA or EC key of the type that the allowlisted algorithm requires is usable. */
function assertPublicKeyFor(alg: AllowedAlgorithm, key: unknown): void {
  const expected = EXPECTED_KEY[alg];
  if (typeof CryptoKey !== 'undefined' && key instanceof CryptoKey) {
    if (key.type === 'public' && key.algorithm.name === expected.webCrypto) return;
  } else if (typeof key === 'object' && key !== null && (key as KeyObject).type === 'public') {
    if ((key as KeyObject).asymmetricKeyType === expected.keyObject) return;
  }
  // Uint8Array (shared secret), private keys, JWK objects and mismatched types are all refused.
  throw new Error('Unusable verification key');
}

const SUB_MAX = 256;
const MAX_ROLES = 20;

function toPrincipal(payload: JWTPayload): Principal {
  const { sub, roles } = payload as JWTPayload & { roles?: unknown };
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > SUB_MAX) throw new Error('Invalid sub');
  if (!Array.isArray(roles) || roles.length > MAX_ROLES || !roles.every((r) => typeof r === 'string')) {
    throw new Error('Invalid roles');
  }
  // Unknown role names are dropped; a token with no known role is authenticated but authorized for nothing.
  const known = (ROLES as readonly string[]).filter((r) => roles.includes(r)) as Role[];
  return { sub, roles: known };
}

export type TokenVerifier = (token: string) => Promise<Principal>;

export function createTokenVerifier(config: AuthConfig): TokenVerifier {
  if (typeof config.keySource !== 'function') throw new Error('A JWT key source must be configured');
  if (typeof config.issuer !== 'string' || config.issuer.trim() === '') throw new Error('JWT issuer must be configured');
  if (typeof config.audience !== 'string' || config.audience.trim() === '') throw new Error('JWT audience must be configured');
  const { keySource, issuer, audience } = config;

  const getKey: JWTVerifyGetKey = async (header, token) => {
    // jose has already rejected algorithms outside the allowlist; check again before using a key.
    if (!isAllowedAlgorithm(header.alg)) throw new Error('Algorithm not allowed');
    if (typeof header.kid !== 'string' || header.kid === '') throw new Error('Missing kid');
    const key = await keySource(header, token);
    assertPublicKeyFor(header.alg, key);
    return key;
  };

  return async (token) => {
    const { payload } = await jwtVerify(token, getKey, {
      algorithms: [...ALLOWED_ALGORITHMS],
      issuer,
      audience,
      clockTolerance: CLOCK_SKEW_SECONDS,
      requiredClaims: ['exp', 'iss', 'aud', 'sub'],
    });
    return toPrincipal(payload);
  };
}

// Three base64url segments; the signature may not be empty, so an unsigned "alg: none" token never matches.
const BEARER_RE = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;
const MAX_TOKEN_LENGTH = 8192;

/**
 * S1: authenticates every request that reaches it. The verified principal is stored in
 * res.locals.principal; nothing else in the request is used for identity (S4). Any failure
 * becomes the same generic 401, and the reason is neither returned nor logged.
 */
export function authenticate(config: AuthConfig): RequestHandler {
  const verify = createTokenVerifier(config);
  return async (req, res, next) => {
    const header = req.headers.authorization;
    const match = typeof header === 'string' && header.length <= MAX_TOKEN_LENGTH + 7 ? BEARER_RE.exec(header) : null;
    if (!match) return next(unauthorized());
    let principal: Principal;
    try {
      principal = await verify(match[1]);
    } catch {
      return next(unauthorized());
    }
    res.locals.principal = principal;
    next();
  };
}

/** The verified caller of a request that passed authenticate(). */
export function principalOf(res: { locals: Record<string, unknown> }): Principal {
  const p = res.locals.principal as Principal | undefined;
  if (!p) throw unauthorized();
  return p;
}
