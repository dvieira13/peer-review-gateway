/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file holds the shared test helpers (app with a fresh in-memory store, sample rubric, review builders). PA3: the app is built with an injected local JWKS (RS256 and ES256 keys generated in memory, no network), a random field-encryption key, and helpers that sign test tokens for mock users.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: used by every integration test, which Claude Code ran with npm test on 2026-11-30 (all passed).
 * Confidence: Medium. The helpers work for every test, but the author has not reviewed the PA3 changes.
 */
import { generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { createLocalJWKSet, SignJWT, type JWK } from 'jose';
import request from 'supertest';
import { expect } from 'vitest';
import { createApp, type AppDeps } from '../src/app';
import { FieldCipher } from '../src/crypto/fieldCipher';
import { MemoryStore } from '../src/store/memoryStore';

export const BASE = '/api/v1/evaluations';

// Documented local-development values of the mock token issuer (README, .env.example).
export const ISSUER = 'http://localhost:9000';
export const AUDIENCE = 'cs763-api';

// Key pairs generated per test run; nothing is read from disk or fetched over the network.
export const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export const RSA_KID = 'test-rs256';
export const EC_KID = 'test-es256';

const jwk = (key: KeyObject, kid: string, alg: string): JWK => ({
  ...(key.export({ format: 'jwk' }) as JWK),
  kid,
  alg,
  use: 'sig',
});
export const publicJwks = { keys: [jwk(rsa.publicKey, RSA_KID, 'RS256'), jwk(ec.publicKey, EC_KID, 'ES256')] };
export const testKeySource = createLocalJWKSet(publicJwks);

/** A fresh 256-bit key for every test run; the same one is used by every app so tests can decrypt. */
export const testFieldKey = randomBytes(32);
export const testCipher = new FieldCipher(testFieldKey);

export interface TestUser {
  sub: string;
  roles: string[];
}
export const ADMIN: TestUser = { sub: 'adm_001', roles: ['admin'] };
// fac_001 teaches CS501 and lab_cybersec; fac_002 teaches CS640 and lab_ai (src/mock).
export const FAC1: TestUser = { sub: 'fac_001', roles: ['faculty_instructor'] };
export const FAC2: TestUser = { sub: 'fac_002', roles: ['faculty_instructor'] };
// stu_001 and stu_002 are members of proj_101; stu_003 of proj_102; stu_004 of proj_103.
export const STU1: TestUser = { sub: 'stu_001', roles: ['student_peer'] };
export const STU2: TestUser = { sub: 'stu_002', roles: ['student_peer'] };
export const STU3: TestUser = { sub: 'stu_003', roles: ['student_peer'] };
export const STU4: TestUser = { sub: 'stu_004', roles: ['student_peer'] };

export interface TokenOptions {
  alg?: 'RS256' | 'ES256';
  kid?: string;
  iss?: string;
  aud?: string | string[];
  /** Seconds since the epoch; defaults to five minutes from now. */
  exp?: number;
  claims?: Record<string, unknown>;
}

export async function signToken(user: TestUser, opts: TokenOptions = {}): Promise<string> {
  const alg = opts.alg ?? 'RS256';
  const key = alg === 'RS256' ? rsa.privateKey : ec.privateKey;
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ roles: user.roles, ...opts.claims })
    .setProtectedHeader({ alg, kid: opts.kid ?? (alg === 'RS256' ? RSA_KID : EC_KID), typ: 'JWT' })
    .setSubject(user.sub)
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(opts.exp ?? now + 300)
    .sign(key);
}

const tokenCache = new Map<string, Promise<string>>();

/** Authorization header for a mock user with a valid RS256 token (cached per user). */
export function authHeader(user: TestUser): Promise<{ Authorization: string }> {
  const cacheKey = `${user.sub}|${user.roles.join(',')}`;
  let token = tokenCache.get(cacheKey);
  if (!token) {
    token = signToken(user);
    tokenCache.set(cacheKey, token);
  }
  return token.then((t) => ({ Authorization: `Bearer ${t}` }));
}

export function makeApp(overrides: Partial<AppDeps> = {}) {
  const store = new MemoryStore();
  const app = createApp({
    store,
    auth: { keySource: testKeySource, issuer: ISSUER, audience: AUDIENCE },
    fieldCipher: testCipher,
    ...overrides,
  });
  return { app, store };
}

type App = ReturnType<typeof makeApp>['app'];
type Scope = { project_id: string } | { course_id: string } | { lab_id: string };

/**
 * Criteria weights 3, 1, 1 with max points 10, 5, 20.
 * Example: points [8, 5, 10] -> (3*0.8 + 1*1 + 1*0.5) / 5 = 78%.
 */
export const rubricBody = (scope: Scope, name = 'Capstone rubric') => ({
  name,
  description: 'Standard project rubric',
  ...scope,
  sections: [
    {
      title: 'Technical',
      criteria: [
        { description: 'Correctness', weight: 3, max_points: 10 },
        { description: 'Security', weight: 1, max_points: 5 },
      ],
    },
    { title: 'Communication', criteria: [{ description: 'Written report', weight: 1, max_points: 20 }] },
  ],
});

export interface RubricResponse {
  id: string;
  bound_project_ids: string[];
  in_use: boolean;
  sections: { criteria: { id: string }[] }[];
}

/** Rubrics are created by an admin unless another caller is given. */
export async function createRubric(app: App, scope: Scope, as: TestUser = ADMIN): Promise<RubricResponse> {
  const res = await request(app).post(`${BASE}/rubrics`).set(await authHeader(as)).send(rubricBody(scope));
  expect(res.status).toBe(201);
  return res.body as RubricResponse;
}

export const criterionIds = (rubric: RubricResponse): string[] =>
  rubric.sections.flatMap((s) => s.criteria.map((c) => c.id));

export const scores = (rubric: RubricResponse, points: number[]) =>
  criterionIds(rubric).map((criterion_id, i) => ({ criterion_id, points: points[i], feedback: `feedback ${i}` }));

/** PA3: the body no longer carries reviewer_id or reviewer_role; both come from the token. */
export const reviewBody = (rubric: RubricResponse, points: number[], comments = 'Overall comments') => ({
  rubric_id: rubric.id,
  scores: scores(rubric, points),
  // Neutral text: tests assert peer reviewer ids appear nowhere in responses.
  comments,
});

export async function submitReview(app: App, projectId: string, as: TestUser, body: ReturnType<typeof reviewBody>) {
  const res = await request(app)
    .post(`${BASE}/projects/${projectId}/reviews`)
    .set(await authHeader(as))
    .send(body);
  expect(res.status).toBe(201);
  return res.body as { id: string; overall_score: number; reviewer_id?: string; reviewer_role: string };
}

// Point sets and the percentage each produces with rubricBody().
export const P94 = [10, 4, 18];
export const P82 = [9, 3, 16];
export const P78 = [8, 5, 10];
export const P59 = [6, 2, 15];
