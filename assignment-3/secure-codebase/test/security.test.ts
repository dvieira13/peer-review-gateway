/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S7 to S9, CWE-1284, T-09 and T-16: tests that review comments and criterion feedback are stored encrypted (AES-256-GCM, versioned) and returned in plaintext to authorized callers, that every write endpoint rejects invalid payloads and unknown fields, that out-of-range weights cannot overflow the score, that error logs carry no row data or identities, that writes and denied writes are audited with a protected actor, and that requests are rate limited and time out.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: run by Claude Code with npm test on 2026-11-30; first run failed as expected before the production code existed, all tests pass after the change.
 * Confidence: Medium. The tests pass, but the author has not reviewed them, and the PostgreSQL store is not exercised (MemoryStore only).
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FieldCipher } from '../src/crypto/fieldCipher';
import { computeOverallScore } from '../src/domain/scoring';
import type { Rubric } from '../src/domain/types';
import { MemoryStore } from '../src/store/memoryStore';
import {
  ADMIN,
  authHeader,
  BASE,
  createRubric,
  FAC1,
  FAC2,
  makeApp,
  P78,
  P94,
  reviewBody,
  rubricBody,
  scores,
  STU1,
  STU2,
  STU3,
  submitReview,
  testCipher,
  testFieldKey,
  type RubricResponse,
} from './helpers';

const reviews = (p: string) => `${BASE}/projects/${p}/reviews`;

describe('S7: field encryption', () => {
  it('stores comments and feedback encrypted and returns them in plaintext to an authorized caller', async () => {
    const { app, store } = makeApp();
    const rubric = await createRubric(app, { course_id: 'CS501' });
    const body = reviewBody(rubric, P78, 'Secret overall comment');
    body.scores[1].feedback = 'Secret criterion feedback';
    const created = await submitReview(app, 'proj_102', STU1, body);

    const raw = await store.getReview('proj_102', created.id);
    expect(raw?.comments).toMatch(/^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]{22}$/);
    expect(JSON.stringify(raw)).not.toContain('Secret');
    for (const s of raw?.scores ?? []) expect(s.feedback).toMatch(/^v1:/);
    // Scores and points stay in clear for the summary and the min-score filter.
    expect(raw?.overall_score).toBe(78);
    expect(raw?.scores[0].points).toBe(P78[0]);

    for (const who of [STU1, FAC1, ADMIN]) {
      const res = await request(app).get(`${reviews('proj_102')}/${created.id}`).set(await authHeader(who));
      expect(res.status).toBe(200);
      expect(res.body.comments).toBe('Secret overall comment');
      expect(res.body.scores[1].feedback).toBe('Secret criterion feedback');
    }

    // An update is re-encrypted with a fresh nonce.
    const before = raw?.comments;
    await request(app)
      .put(`${reviews('proj_102')}/${created.id}`)
      .set(await authHeader(STU1))
      .send({ scores: scores(rubric, P94), comments: 'Secret overall comment' });
    const after = await store.getReview('proj_102', created.id);
    expect(after?.comments).toMatch(/^v1:/);
    expect(after?.comments).not.toBe(before);
  });

  it('keeps null comments and feedback as null', async () => {
    const { app, store } = makeApp();
    const rubric = await createRubric(app, { course_id: 'CS501' });
    const body = { rubric_id: rubric.id, scores: scores(rubric, P78).map((s) => ({ ...s, feedback: null })), comments: null };
    const res = await request(app).post(reviews('proj_102')).set(await authHeader(FAC1)).send(body);
    expect(res.status).toBe(201);
    expect(res.body.comments).toBeNull();
    const raw = await store.getReview('proj_102', res.body.id);
    expect(raw?.comments).toBeNull();
    expect(raw?.scores.every((s) => s.feedback === null)).toBe(true);
  });

  it('uses a random 96-bit nonce, authenticates the ciphertext and binds it to its record', () => {
    const a = testCipher.encrypt('hello', 'review:1:comments');
    const b = testCipher.encrypt('hello', 'review:1:comments');
    expect(a).not.toBe(b);
    expect(Buffer.from(a.split(':')[1], 'base64url')).toHaveLength(12);
    expect(testCipher.decrypt(a, 'review:1:comments')).toBe('hello');
    // Moved to another record or field.
    expect(() => testCipher.decrypt(a, 'review:2:comments')).toThrow();
    // Tampered ciphertext or tag.
    const parts = a.split(':');
    const flipped = Buffer.from(parts[2], 'base64url');
    flipped[0] ^= 1;
    expect(() => testCipher.decrypt([parts[0], parts[1], flipped.toString('base64url'), parts[3]].join(':'), 'review:1:comments')).toThrow();
    // Unknown version prefix or wrong key.
    expect(() => testCipher.decrypt(`v2:${a.slice(3)}`, 'review:1:comments')).toThrow();
    expect(() => new FieldCipher(Buffer.alloc(32, 1)).decrypt(a, 'review:1:comments')).toThrow();
  });

  it('refuses a key that is not 32 bytes', () => {
    expect(() => new FieldCipher(Buffer.alloc(16))).toThrow();
    expect(() => new FieldCipher(Buffer.alloc(31))).toThrow();
    expect(() => new FieldCipher(testFieldKey)).not.toThrow();
  });
});

describe('S8: every write endpoint validates its input', () => {
  let app: ReturnType<typeof makeApp>['app'];
  let rubric: RubricResponse;
  let writer: { Authorization: string };
  beforeEach(async () => {
    app = makeApp().app;
    rubric = await createRubric(app, { course_id: 'CS501' });
    writer = await authHeader(FAC1);
  });

  const withCriterion = (patch: Record<string, unknown>) => {
    const b = rubricBody({ course_id: 'CS790' }) as Record<string, unknown> & ReturnType<typeof rubricBody>;
    Object.assign(b.sections[0].criteria[0], patch);
    return b;
  };
  const invalidRubrics: [string, unknown][] = [
    ['not an object', [1, 2]],
    ['unknown top-level field', { ...rubricBody({ course_id: 'CS790' }), owner: 'fac_001' }],
    ['unknown section field', { ...rubricBody({ course_id: 'CS790' }), sections: [{ title: 't', criteria: [{ description: 'd', weight: 1, max_points: 1 }], x: 1 }] }],
    ['unknown criterion field', withCriterion({ id: 'client-chosen' })],
    ['weight 1e308', withCriterion({ weight: 1e308 })],
    ['weight above 1000', withCriterion({ weight: 1000.5 })],
    ['max_points above 1000', withCriterion({ max_points: 1e6 })],
    ['weight as string', withCriterion({ weight: '3' })],
    ['name too long', { ...rubricBody({ course_id: 'CS790' }), name: 'x'.repeat(201) }],
    ['scope id with bad shape', rubricBody({ course_id: "CS790'; DROP TABLE rubrics;--" })],
    ['sections not an array', { ...rubricBody({ course_id: 'CS790' }), sections: 'all' }],
  ];

  it.each(invalidRubrics)('POST /rubrics rejects %s with 400', async (_name, body) => {
    const res = await request(app).post(`${BASE}/rubrics`).set(writer).send(body as object);
    expect(res.status).toBe(400);
  });

  it.each(invalidRubrics)('PUT /rubrics/{id} rejects %s with 400', async (_name, body) => {
    const unused = await createRubric(app, { course_id: 'CS790' }, FAC1);
    const res = await request(app).put(`${BASE}/rubrics/${unused.id}`).set(writer).send(body as object);
    expect(res.status).toBe(400);
  });

  it('DELETE /rubrics/{id} rejects a request body and treats a malformed id as not found', async () => {
    const unused = await createRubric(app, { course_id: 'CS790' }, FAC1);
    expect((await request(app).delete(`${BASE}/rubrics/${unused.id}`).set(writer).send({ force: true })).status).toBe(400);
    expect((await request(app).delete(`${BASE}/rubrics/not-a-uuid`).set(writer)).status).toBe(404);
    expect((await request(app).delete(`${BASE}/rubrics/${unused.id}`).set(writer)).status).toBe(204);
  });

  const invalidReviews = (r: RubricResponse): [string, unknown][] => {
    const ok = reviewBody(r, P78);
    const withScore = (patch: Record<string, unknown>) => ({ ...ok, scores: ok.scores.map((s, i) => (i === 0 ? { ...s, ...patch } : s)) });
    return [
      ['not an object', 'text'],
      ['unknown field', { ...ok, project_id: 'proj_101' }],
      ['reviewer_id in the body', { ...ok, reviewer_id: 'fac_001' }],
      ['reviewer_role in the body', { ...ok, reviewer_role: 'faculty_instructor' }],
      ['unknown score field', withScore({ weight: 5 })],
      ['points as string', withScore({ points: '8' })],
      ['negative points', withScore({ points: -1 })],
      ['points 1e308', withScore({ points: 1e308 })],
      ['criterion_id not a UUID', withScore({ criterion_id: 'abc' })],
      ['feedback too long', withScore({ feedback: 'x'.repeat(5001) })],
      ['comments not a string', { ...ok, comments: 42 }],
      ['comments too long', { ...ok, comments: 'x'.repeat(5001) }],
      ['empty scores', { ...ok, scores: [] }],
      ['too many scores', { ...ok, scores: Array.from({ length: 501 }, () => ok.scores[0]) }],
    ];
  };

  it('POST /projects/{id}/reviews rejects every invalid payload with 400', async () => {
    const auth = await authHeader(STU1);
    for (const [name, body] of [...invalidReviews(rubric), ['rubric_id not a UUID', { ...reviewBody(rubric, P78), rubric_id: 'r1' }]] as const) {
      const res = await request(app).post(reviews('proj_102')).set(auth).send(body as object);
      expect(res.status, name).toBe(400);
    }
  });

  it('PUT /projects/{id}/reviews/{id} rejects every invalid payload with 400', async () => {
    const created = await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78));
    const auth = await authHeader(STU1);
    const url = `${reviews('proj_102')}/${created.id}`;
    for (const [name, body] of [...invalidReviews(rubric), ['other rubric_id', { ...reviewBody(rubric, P78), rubric_id: '00000000-0000-4000-8000-000000000000' }]] as const) {
      const res = await request(app).put(url).set(auth).send(body as object);
      expect(res.status, name).toBe(400);
    }
    // Nothing was changed by the rejected requests.
    expect((await request(app).get(url).set(auth)).body.overall_score).toBe(78);
  });

  it('DELETE /projects/{id}/reviews/{id} rejects a request body', async () => {
    const created = await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78));
    const auth = await authHeader(STU1);
    const url = `${reviews('proj_102')}/${created.id}`;
    expect((await request(app).delete(url).set(auth).send({ cascade: true })).status).toBe(400);
    expect((await request(app).get(url).set(auth)).status).toBe(200);
  });

  it('keeps the 100kb request size limit', async () => {
    const res = await request(app)
      .post(`${BASE}/rubrics`)
      .set(writer)
      .send({ ...rubricBody({ course_id: 'CS790' }), description: 'x'.repeat(120_000) });
    expect(res.status).toBe(413);
  });
});

describe('CWE-1284: bounded quantities cannot overflow the score', () => {
  it('rejects a weight of 1e308 instead of storing a rubric that breaks scoring', async () => {
    const { app } = makeApp();
    const body = rubricBody({ course_id: 'CS501' });
    body.sections[0].criteria[0].weight = 1e308;
    body.sections[0].criteria[1].weight = 1e308;
    const res = await request(app).post(`${BASE}/rubrics`).set(await authHeader(FAC1)).send(body);
    expect(res.status).toBe(400);
  });

  it('refuses to return a non-finite or out-of-range score from the calculation', () => {
    const huge: Rubric = {
      id: 'r',
      name: 'r',
      description: null,
      scope: { type: 'course', id: 'CS501' },
      sections: [{ title: 's', description: null, criteria: [
        { id: 'a', description: 'a', weight: Number.MAX_VALUE, max_points: 10 },
        { id: 'b', description: 'b', weight: Number.MAX_VALUE, max_points: 10 },
      ] }],
      created_at: '2026-11-30T00:00:00.000Z',
      updated_at: '2026-11-30T00:00:00.000Z',
    };
    expect(() => computeOverallScore(huge, [
      { criterion_id: 'a', points: 10, feedback: null },
      { criterion_id: 'b', points: 10, feedback: null },
    ])).toThrow();
  });
});

describe('S9 and CWE-1284: error logs carry no row data, identities, keys or tokens', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs only the error class and code for an unexpected store error and returns a generic 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new MemoryStore();
    const { app } = makeApp({ store });
    const rubric = await createRubric(app, { course_id: 'CS501' });
    const pgLike = Object.assign(new Error('new row for relation "reviews" violates check constraint "reviews_overall_score_check"'), {
      code: '23514',
      detail: 'Failing row contains (5d0c..., proj_102, ..., stu_001, student_peer, ...).',
      constraint: 'reviews_overall_score_check',
    });
    vi.spyOn(store, 'createReview').mockRejectedValue(pgLike);
    const auth = await authHeader(STU1);
    const res = await request(app).post(reviews('proj_102')).set(auth).send(reviewBody(rubric, P78, 'plaintext comment'));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'internal_error', message: 'Internal server error' } });
    const logged = JSON.stringify(spy.mock.calls);
    expect(spy).toHaveBeenCalled();
    for (const secret of ['stu_001', 'Failing row', 'plaintext comment', auth.Authorization.slice(7), testFieldKey.toString('base64')]) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe('T-09: audit records for rubric and review writes, including denied requests', () => {
  it('records the verified actor, action, target and time, and protects the actor identity', async () => {
    const store = new MemoryStore();
    const { app } = makeApp({ store });
    const unused = await createRubric(app, { course_id: 'CS790' }, FAC1);
    await request(app).put(`${BASE}/rubrics/${unused.id}`).set(await authHeader(FAC1)).send(rubricBody({ course_id: 'CS790' }, 'Renamed'));
    await request(app).delete(`${BASE}/rubrics/${unused.id}`).set(await authHeader(STU2)); // denied: 403
    await request(app).delete(`${BASE}/rubrics/${unused.id}`).set(await authHeader(FAC1));

    const rubric = await createRubric(app, { course_id: 'CS501' }, ADMIN);
    const created = await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78));
    const url = `${reviews('proj_102')}/${created.id}`;
    await request(app).put(url).set(await authHeader(STU1)).send({ scores: scores(rubric, P94) });
    await request(app).put(url).set(await authHeader(STU3)).send({ scores: scores(rubric, P94) }); // denied: 404
    await request(app).delete(url).set(await authHeader(FAC2)); // denied: 404
    await request(app).delete(url); // denied: 401, no verified actor
    await request(app).delete(url).set(await authHeader(STU1));

    const events = store.listAuditEvents();
    const summary = events.map((e) => [e.action, e.outcome, e.status]);
    expect(summary).toEqual([
      ['rubric.create', 'success', 201],
      ['rubric.update', 'success', 200],
      ['rubric.delete', 'denied', 403],
      ['rubric.delete', 'success', 204],
      ['rubric.create', 'success', 201],
      ['review.create', 'success', 201],
      ['review.update', 'success', 200],
      ['review.update', 'denied', 404],
      ['review.delete', 'denied', 404],
      ['review.delete', 'denied', 401],
      ['review.delete', 'success', 204],
    ]);
    for (const e of events) {
      expect(Number.isNaN(Date.parse(e.at))).toBe(false);
      expect(e.target_id).not.toBeNull();
    }
    expect(events[0].target_id).toBe(unused.id);
    expect(events[5].target_id).toBe(`proj_102/${created.id}`);

    // The actor is stored encrypted: no peer reviewer identity is readable without the key.
    expect(JSON.stringify(events)).not.toMatch(/stu_00\d|fac_00\d|adm_001/);
    const actors = events.map((e) => (e.actor === null ? null : testCipher.decrypt(e.actor, 'audit:actor')));
    expect(actors).toEqual(['fac_001', 'fac_001', 'stu_002', 'fac_001', 'adm_001', 'stu_001', 'stu_001', 'stu_003', 'fac_002', null, 'stu_001']);
  });

  it('does not audit reads', async () => {
    const store = new MemoryStore();
    const { app } = makeApp({ store });
    await request(app).get(`${BASE}/rubrics`).set(await authHeader(FAC1));
    expect(store.listAuditEvents()).toHaveLength(0);
  });
});

describe('T-16: request budget', () => {
  it('rate limits each authenticated client', async () => {
    const { app } = makeApp({ limits: { perUser: 3 } });
    const a = await authHeader(FAC1);
    const b = await authHeader(STU1);
    for (let i = 0; i < 3; i++) expect((await request(app).get(`${BASE}/rubrics`).set(a)).status).toBe(200);
    const limited = await request(app).get(`${BASE}/rubrics`).set(a);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('too_many_requests');
    // Another caller has its own budget.
    expect((await request(app).get(`${BASE}/rubrics`).set(b)).status).toBe(200);
  });

  it('rate limits each client address before authentication, but not /health', async () => {
    const { app } = makeApp({ limits: { perIp: 2 } });
    expect((await request(app).get(`${BASE}/rubrics`)).status).toBe(401);
    expect((await request(app).get(`${BASE}/rubrics`)).status).toBe(401);
    expect((await request(app).get(`${BASE}/rubrics`)).status).toBe(429);
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('times out a request that takes too long', async () => {
    const store = new MemoryStore();
    vi.spyOn(store, 'listRubrics').mockImplementation(() => new Promise(() => undefined));
    const { app } = makeApp({ store, limits: { requestTimeoutMs: 50 } });
    const res = await request(app).get(`${BASE}/rubrics`).set(await authHeader(FAC1));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('timeout');
  });
});
