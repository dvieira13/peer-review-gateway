/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S4 to S6, CWE-639 and CWE-204: tests that another user cannot read, update or delete a review (404 with the not-found body), that lower-privilege roles get 403 on restricted endpoints, that unknown roles are denied by default, that list endpoints return only readable reviews, and that teaching relationships come from the mock data only.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: run by Claude Code with npm test on 2026-11-30; first run failed as expected before the authorization code existed, all tests pass after the change.
 * Confidence: Medium. The tests pass and cover each role rule in the prompt, but the author has not reviewed them.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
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
  signToken,
  STU1,
  STU2,
  STU3,
  STU4,
  submitReview,
  type RubricResponse,
  type TestUser,
} from './helpers';

let app: ReturnType<typeof makeApp>['app'];
let rubric: RubricResponse;
const reviews = (p: string) => `${BASE}/projects/${p}/reviews`;
const MISSING = '00000000-0000-4000-8000-000000000000';

beforeEach(async () => {
  app = makeApp().app;
  rubric = await createRubric(app, { course_id: 'CS501' });
});

describe('S5/S6 and CWE-639: a review is only reachable by its author, teaching faculty and admin', () => {
  it('returns 404 with the not-found body when another user reads, updates or deletes a review', async () => {
    const own = await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78, 'private words'));
    const url = `${reviews('proj_102')}/${own.id}`;
    const missingUrl = `${reviews('proj_102')}/${MISSING}`;

    for (const other of [STU2, STU4, FAC2]) {
      const auth = await authHeader(other);
      const pairs = [
        [await request(app).get(url).set(auth), await request(app).get(missingUrl).set(auth)],
        [
          await request(app).put(url).set(auth).send({ scores: scores(rubric, P94), comments: 'hijacked' }),
          await request(app).put(missingUrl).set(auth).send({ scores: scores(rubric, P94), comments: 'hijacked' }),
        ],
        [await request(app).delete(url).set(auth), await request(app).delete(missingUrl).set(auth)],
      ];
      for (const [real, missing] of pairs) {
        expect(real.status, other.sub).toBe(404);
        expect(real.body).toEqual(missing.body);
      }
    }

    // The review is unchanged and still readable by its author.
    const after = await request(app).get(url).set(await authHeader(STU1));
    expect(after.status).toBe(200);
    expect(after.body.comments).toBe('private words');
    expect(after.body.overall_score).toBe(78);
  });

  it('lets teaching faculty read but not update or delete a review they did not write', async () => {
    const own = await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78));
    const url = `${reviews('proj_102')}/${own.id}`;
    const auth = await authHeader(FAC1);
    expect((await request(app).get(url).set(auth)).status).toBe(200);
    expect((await request(app).put(url).set(auth).send({ scores: scores(rubric, P94) })).status).toBe(404);
    expect((await request(app).delete(url).set(auth)).status).toBe(404);
  });

  it('decides teaching from the mock data only: CS790 has no instructor, fac_002 does not teach CS501', async () => {
    const own = await submitReview(app, 'proj_101', STU3, reviewBody(rubric, P78));
    const url = `${reviews('proj_101')}/${own.id}`;
    expect((await request(app).get(url).set(await authHeader(FAC2))).status).toBe(404);
    // A claim in the token does not make the caller an instructor.
    const token = await signToken(FAC2, { claims: { courses: ['CS501'], instructor_ids: ['fac_002'] } });
    expect((await request(app).get(url).set('Authorization', `Bearer ${token}`)).status).toBe(404);
  });

  it('lists only the reviews the caller may read', async () => {
    await submitReview(app, 'proj_102', STU1, reviewBody(rubric, P78));
    await submitReview(app, 'proj_102', STU2, reviewBody(rubric, P94));
    await submitReview(app, 'proj_102', FAC2, reviewBody(rubric, P94));
    const list = async (as: TestUser) =>
      (await request(app).get(reviews('proj_102')).set(await authHeader(as))).body.count as number;
    expect(await list(STU1)).toBe(1);
    expect(await list(STU2)).toBe(1);
    expect(await list(STU4)).toBe(0);
    expect(await list(FAC2)).toBe(1);
    expect(await list(FAC1)).toBe(3);
    expect(await list(ADMIN)).toBe(3);
  });

  it('lets a student read the summary of their own project only, with the same 404 as an unknown project', async () => {
    await submitReview(app, 'proj_101', FAC1, reviewBody(rubric, P78));
    // stu_001 is a member of proj_101 but not of proj_102.
    const auth = await authHeader(STU1);
    const mine = await request(app).get(`${BASE}/projects/proj_101/summary`).set(auth);
    expect(mine.status).toBe(200);
    expect(mine.body.faculty_instructor.review_count).toBe(1);
    expect(JSON.stringify(mine.body)).not.toContain('fac_001');
    const other = await request(app).get(`${BASE}/projects/proj_102/summary`).set(auth);
    const unknown = await request(app).get(`${BASE}/projects/proj_999/summary`).set(auth);
    expect(other.status).toBe(404);
    expect(other.body).toEqual(unknown.body);
    // fac_002 does not teach CS501 or lab_cybersec.
    expect((await request(app).get(`${BASE}/projects/proj_101/summary`).set(await authHeader(FAC2))).status).toBe(404);
  });

  it('returns 404 with the unknown-scope body for a report on a course or lab the faculty does not teach', async () => {
    const auth = await authHeader(FAC2);
    const notTaught = await request(app).get(`${BASE}/reports?course_id=CS501`).set(auth);
    const unknown = await request(app).get(`${BASE}/reports?course_id=CS999`).set(auth);
    expect(notTaught.status).toBe(404);
    expect(notTaught.body).toEqual(unknown.body);
    expect((await request(app).get(`${BASE}/reports?lab_id=lab_cybersec`).set(auth)).status).toBe(404);
    // CS790 has no instructor assigned, so only admin can read its report.
    expect((await request(app).get(`${BASE}/reports?course_id=CS790`).set(await authHeader(FAC1))).status).toBe(404);
    expect((await request(app).get(`${BASE}/reports?course_id=CS790`).set(await authHeader(ADMIN))).status).toBe(200);
  });
});

describe('S5/S6: lower-privilege roles get 403 on restricted operations', () => {
  it('forbids a student_peer from creating, updating or deleting rubrics, but allows reading', async () => {
    const auth = await authHeader(STU1);
    const unused = await createRubric(app, { course_id: 'CS790' }, FAC1);
    const forbidden = [
      await request(app).post(`${BASE}/rubrics`).set(auth).send(rubricBody({ course_id: 'CS790' })),
      await request(app).put(`${BASE}/rubrics/${unused.id}`).set(auth).send(rubricBody({ course_id: 'CS790' }, 'x')),
      await request(app).delete(`${BASE}/rubrics/${unused.id}`).set(auth),
    ];
    for (const res of forbidden) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    }
    expect((await request(app).get(`${BASE}/rubrics/${unused.id}`).set(auth)).status).toBe(200);
  });

  it('forbids a student_peer from reading reports', async () => {
    const res = await request(app).get(`${BASE}/reports?course_id=CS501`).set(await authHeader(STU1));
    expect(res.status).toBe(403);
  });

  it('forbids an admin from submitting a review (no reviewer role)', async () => {
    const res = await request(app).post(reviews('proj_102')).set(await authHeader(ADMIN)).send(reviewBody(rubric, P78));
    expect(res.status).toBe(403);
  });

  it('denies by default: a token with no known role is refused everywhere', async () => {
    const nobody = await authHeader({ sub: 'x_001', roles: ['guest', 'ADMIN'] });
    const empty = await authHeader({ sub: 'x_002', roles: [] });
    for (const auth of [nobody, empty]) {
      expect((await request(app).get(`${BASE}/rubrics`).set(auth)).status).toBe(403);
      expect((await request(app).get(reviews('proj_101')).set(auth)).status).toBe(403);
      expect((await request(app).post(reviews('proj_102')).set(auth).send(reviewBody(rubric, P78))).status).toBe(403);
      expect((await request(app).get(`${BASE}/projects/proj_101/summary`).set(auth)).status).toBe(403);
      expect((await request(app).get(`${BASE}/reports?course_id=CS501`).set(auth)).status).toBe(403);
    }
  });

  it('refuses a review from a token that carries both reviewer roles (ambiguous review type)', async () => {
    const both = await authHeader({ sub: 'x_003', roles: ['faculty_instructor', 'student_peer'] });
    expect((await request(app).post(reviews('proj_102')).set(both).send(reviewBody(rubric, P78))).status).toBe(403);
  });
});

describe('S5: the owner is stored from the verified token', () => {
  it('stores the token sub as reviewer_id and the token role as the review type', async () => {
    const { app: a, store } = makeApp();
    const r = await createRubric(a, { course_id: 'CS501' });
    const created = await submitReview(a, 'proj_102', STU1, reviewBody(r, P78));
    const stored = await store.getReview('proj_102', created.id);
    expect(stored?.reviewer_id).toBe('stu_001');
    expect(stored?.reviewer_role).toBe('student_peer');
  });
});
