/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file tests the review endpoints end to end (faculty and peer submission, anonymity, verification constraints, min-grade filter, update and delete). PA3: every request carries a signed token, the reviewer and review type come from the token, and the 409/422 reviewer cases are replaced by one uniform response (CWE-204).
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: run by Claude Code with npm test on 2026-11-30; all tests pass.
 * Confidence: Medium. The tests pass, but the author has not reviewed the PA3 changes.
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
  P59,
  P78,
  P94,
  reviewBody,
  scores,
  STU1,
  STU3,
  STU4,
  submitReview,
  type RubricResponse,
} from './helpers';

let app: ReturnType<typeof makeApp>['app'];
let rubric: RubricResponse;
const reviews = (p: string) => `${BASE}/projects/${p}/reviews`;

beforeEach(async () => {
  app = makeApp().app;
  rubric = await createRubric(app, { course_id: 'CS501' });
});

describe('POST /projects/{project_id}/reviews', () => {
  it('stores a faculty review with its weighted percentage, and takes reviewer and type from the token', async () => {
    const res = await request(app).post(reviews('proj_101')).set(await authHeader(FAC1)).send(reviewBody(rubric, P78));
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${reviews('proj_101')}/${res.body.id}`);
    expect(res.body.overall_score).toBe(78);
    expect(res.body.reviewer_id).toBe('fac_001');
    expect(res.body.reviewer_role).toBe('faculty_instructor');
    expect(res.body.rubric_id).toBe(rubric.id);
    expect(res.body.comments).toBe('Overall comments');
  });

  it('returns a student_peer reviewer_id only to its author and to admin', async () => {
    const created = await submitReview(app, 'proj_101', STU3, reviewBody(rubric, P94));
    expect(created.reviewer_role).toBe('student_peer');
    expect(created.reviewer_id).toBe('stu_003');

    const url = `${reviews('proj_101')}/${created.id}`;
    expect((await request(app).get(url).set(await authHeader(STU3))).body.reviewer_id).toBe('stu_003');
    expect((await request(app).get(url).set(await authHeader(ADMIN))).body.reviewer_id).toBe('stu_003');

    // fac_001 teaches CS501 and may read the review, but not the peer reviewer's identity.
    const asFaculty = await request(app).get(url).set(await authHeader(FAC1));
    expect(asFaculty.status).toBe(200);
    expect(asFaculty.body).not.toHaveProperty('reviewer_id');
    const list = await request(app).get(reviews('proj_101')).set(await authHeader(FAC1));
    expect(list.body.data[0]).not.toHaveProperty('reviewer_id');
    expect(JSON.stringify(list.body)).not.toContain('stu_003');
  });

  it('enforces verification constraints', async () => {
    const post = async (project: string, body: object, as = FAC1) =>
      request(app).post(reviews(project)).set(await authHeader(as)).send(body);

    // rubric_id is not the project's governing rubric.
    const wrongRubric = { ...reviewBody(rubric, P78), rubric_id: '00000000-0000-4000-8000-000000000000' };
    expect((await post('proj_101', wrongRubric)).status).toBe(422);
    // A criterion is missing.
    const missing = reviewBody(rubric, P78);
    missing.scores = missing.scores.slice(1);
    expect((await post('proj_101', missing)).status).toBe(422);
    // Points above max_points.
    const tooHigh = await post('proj_101', reviewBody(rubric, [11, 5, 20]));
    expect(tooHigh.status).toBe(422);
    expect(tooHigh.body.error.details[0]).toContain('exceed max_points');
    // Missing fields.
    expect((await post('proj_101', {})).status).toBe(400);
    // Project with no governing rubric, and an unknown project.
    expect((await post('proj_104', reviewBody(rubric, P78))).status).toBe(422);
    expect((await post('proj_999', reviewBody(rubric, P78))).status).toBe(404);
  });

  it('rejects identity or role sent in the body (S4)', async () => {
    for (const extra of [{ reviewer_id: 'fac_002' }, { reviewer_role: 'faculty_instructor' }]) {
      const res = await request(app)
        .post(reviews('proj_102'))
        .set(await authHeader(STU1))
        .send({ ...reviewBody(rubric, P78), ...extra });
      expect(res.status).toBe(400);
    }
  });

  it('answers a duplicate review and a review of the own project with the same response (CWE-204)', async () => {
    await submitReview(app, 'proj_102', FAC1, reviewBody(rubric, P78));
    const duplicate = await request(app).post(reviews('proj_102')).set(await authHeader(FAC1)).send(reviewBody(rubric, P94));
    // stu_001 is a member of proj_101.
    const ownProject = await request(app).post(reviews('proj_101')).set(await authHeader(STU1)).send(reviewBody(rubric, P94));
    expect(duplicate.status).toBe(409);
    expect(ownProject.status).toBe(409);
    expect(ownProject.body).toEqual(duplicate.body);
    expect(JSON.stringify(duplicate.body)).not.toMatch(/fac_001|stu_001|member|already/i);
  });
});

describe('GET /projects/{project_id}/reviews', () => {
  beforeEach(async () => {
    await submitReview(app, 'proj_101', FAC1, reviewBody(rubric, P78));
    await submitReview(app, 'proj_101', STU3, reviewBody(rubric, P59));
    await submitReview(app, 'proj_101', FAC2, reviewBody(rubric, P94));
    await submitReview(app, 'proj_102', FAC1, reviewBody(rubric, P94));
  });

  const listScores = (body: { data: { overall_score: number }[] }) => body.data.map((r) => r.overall_score);
  const list = async (url: string, as = FAC1) => request(app).get(url).set(await authHeader(as));

  it('returns only the reviews of that project (teaching faculty sees all of them)', async () => {
    const res = await list(reviews('proj_101'));
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(3);
    expect(listScores(res.body)).toEqual([78, 59, 94]);
  });

  it('returns only the caller\'s own reviews to a reviewer who does not teach the project', async () => {
    // fac_002 does not teach CS501 or lab_cybersec.
    expect(listScores((await list(reviews('proj_101'), FAC2)).body)).toEqual([94]);
    expect(listScores((await list(reviews('proj_101'), STU3)).body)).toEqual([59]);
    expect((await list(reviews('proj_101'), STU4)).body.count).toBe(0);
    expect((await list(reviews('proj_101'), ADMIN)).body.count).toBe(3);
  });

  it('filters by minimum grade (overall percentage)', async () => {
    const res = await list(`${reviews('proj_101')}?min_score=75`);
    expect(listScores(res.body)).toEqual([78, 94]);
    const exact = await list(`${reviews('proj_101')}?min_score=94`);
    expect(listScores(exact.body)).toEqual([94]);
  });

  it('filters by role and sorts by score', async () => {
    const res = await list(`${reviews('proj_101')}?reviewer_role=faculty_instructor&sort=overall_score&order=desc`);
    expect(listScores(res.body)).toEqual([94, 78]);
  });

  it('rejects invalid query values with 400', async () => {
    expect((await list(`${reviews('proj_101')}?min_score=abc`)).status).toBe(400);
    expect((await list(`${reviews('proj_101')}?min_score=101`)).status).toBe(400);
    expect((await list(`${reviews('proj_101')}?min_score=1&min_score=2`)).status).toBe(400);
    expect((await list(`${reviews('proj_101')}?sort=name`)).status).toBe(400);
    expect((await list(reviews('proj_999'))).status).toBe(404);
  });
});

describe('GET/PUT/DELETE /projects/{project_id}/reviews/{review_id}', () => {
  it('updates scores and recomputes the percentage, then deletes', async () => {
    const created = await submitReview(app, 'proj_101', FAC1, reviewBody(rubric, P78));
    const url = `${reviews('proj_101')}/${created.id}`;
    const auth = await authHeader(FAC1);

    const put = await request(app).put(url).set(auth).send({ scores: scores(rubric, P94), comments: 'Revised' });
    expect(put.status).toBe(200);
    expect(put.body.overall_score).toBe(94);
    expect(put.body.comments).toBe('Revised');
    expect((await request(app).get(url).set(auth)).body.overall_score).toBe(94);

    const del = await request(app).delete(url).set(auth);
    expect(del.status).toBe(204);
    expect((await request(app).get(url).set(auth)).status).toBe(404);
    expect((await request(app).delete(url).set(auth)).status).toBe(404);
  });

  it('does not allow changing the reviewer, and validates scores on update', async () => {
    const created = await submitReview(app, 'proj_101', FAC1, reviewBody(rubric, P78));
    const url = `${reviews('proj_101')}/${created.id}`;
    const auth = await authHeader(FAC1);
    const changeReviewer = await request(app).put(url).set(auth).send({ reviewer_id: 'fac_002', scores: scores(rubric, P94) });
    expect(changeReviewer.status).toBe(400);
    const tooHigh = await request(app).put(url).set(auth).send({ scores: scores(rubric, [10, 6, 20]) });
    expect(tooHigh.status).toBe(422);
  });

  it('lets an admin update and delete any review', async () => {
    const created = await submitReview(app, 'proj_101', STU3, reviewBody(rubric, P78));
    const url = `${reviews('proj_101')}/${created.id}`;
    const auth = await authHeader(ADMIN);
    const put = await request(app).put(url).set(auth).send({ scores: scores(rubric, P59), comments: null });
    expect(put.status).toBe(200);
    expect(put.body.overall_score).toBe(59);
    expect((await request(app).delete(url).set(auth)).status).toBe(204);
  });

  it('returns 404 when the review belongs to another project or the id is malformed', async () => {
    const created = await submitReview(app, 'proj_101', FAC1, reviewBody(rubric, P78));
    const auth = await authHeader(FAC1);
    expect((await request(app).get(`${reviews('proj_102')}/${created.id}`).set(auth)).status).toBe(404);
    expect((await request(app).get(`${reviews('proj_101')}/not-a-uuid`).set(auth)).status).toBe(404);
  });
});
