/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file tests GET /reports with course and lab filters, section, min-score and sort options, and grading status. PA3: reports are requested by the faculty_instructor who teaches the course or lab (or an admin), with a signed token.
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
  P82,
  P94,
  reviewBody,
  STU1,
  STU3,
  submitReview,
  type TestUser,
} from './helpers';

type Row = { project_id: string; grading_status: string; faculty_instructor: { mean_score: number | null } };
const ids = (body: { projects: Row[] }) => body.projects.map((p) => p.project_id);

describe('GET /reports', () => {
  let app: ReturnType<typeof makeApp>['app'];
  // fac_001 teaches CS501 and lab_cybersec; fac_002 teaches CS640 and lab_ai.
  const get = async (query: string, as: TestUser = FAC1) =>
    request(app).get(`${BASE}/reports${query}`).set(await authHeader(as));

  beforeEach(async () => {
    app = makeApp().app;
    const cs501 = await createRubric(app, { course_id: 'CS501' });
    const cs640 = await createRubric(app, { course_id: 'CS640' });
    await submitReview(app, 'proj_101', FAC1, reviewBody(cs501, P94));
    await submitReview(app, 'proj_101', STU3, reviewBody(cs501, P78));
    await submitReview(app, 'proj_102', FAC1, reviewBody(cs501, P59));
    await submitReview(app, 'proj_104', STU1, reviewBody(cs640, P82));
    await submitReview(app, 'proj_106', FAC2, reviewBody(cs640, P82));
  });

  it('returns one consolidated report for a course', async () => {
    const res = await get('?course_id=CS501');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['content-disposition']).toBe('attachment; filename="evaluation-report-course-CS501.json"');
    expect(res.body).toMatchObject({ report_type: 'course', course_id: 'CS501', project_count: 3 });
    expect(ids(res.body)).toEqual(['proj_101', 'proj_102', 'proj_103']);
    expect(res.body.projects.map((p: Row) => p.grading_status)).toEqual(['graded', 'graded', 'not_started']);
    expect(res.body.grading_status_counts).toEqual({ no_rubric: 0, not_started: 1, in_progress: 0, graded: 2 });
    expect(res.body.totals.faculty_instructor).toMatchObject({ review_count: 2, mean_score: 76.5 });
    expect(res.body.totals.student_peer).toMatchObject({ review_count: 1, mean_score: 78 });
    expect(res.body.projects[0].faculty_instructor.mean_score).toBe(94);
    expect(res.body.projects[0].student_peer.mean_score).toBe(78);
  });

  it('returns one consolidated report for a lab, spanning courses', async () => {
    const res = await get('?lab_id=lab_cybersec');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ report_type: 'lab', lab_id: 'lab_cybersec', project_count: 3 });
    expect(ids(res.body)).toEqual(['proj_101', 'proj_102', 'proj_106']);
    expect(res.body.totals.faculty_instructor.review_count).toBe(3);

    const ai = await get('?lab_id=lab_ai', FAC2);
    expect(ids(ai.body)).toEqual(['proj_103', 'proj_104', 'proj_105']);
    expect(ai.body.projects[1].grading_status).toBe('in_progress');
  });

  it('filters by section and minimum faculty mean, and sorts', async () => {
    const section = await get('?course_id=CS501&section=A2');
    expect(ids(section.body)).toEqual(['proj_103']);

    const min = await get('?course_id=CS501&min_score=80');
    expect(ids(min.body)).toEqual(['proj_101']);
    expect(min.body.totals.faculty_instructor.review_count).toBe(1);

    const sorted = await get('?lab_id=lab_cybersec&sort=faculty_mean&order=desc');
    expect(ids(sorted.body)).toEqual(['proj_101', 'proj_106', 'proj_102']);
  });

  it('can include raw reviews, keeping peer reviewers anonymous to faculty', async () => {
    const res = await get('?course_id=CS501&include_reviews=true');
    const reviews = res.body.projects[0].reviews;
    expect(reviews).toHaveLength(2);
    expect(reviews.find((r: { reviewer_role: string }) => r.reviewer_role === 'student_peer')).not.toHaveProperty('reviewer_id');
    expect(JSON.stringify(res.body)).not.toContain('stu_003');
    // Comments are decrypted for the authorized faculty caller.
    expect(reviews[0].comments).toBe('Overall comments');
  });

  it('reports projects with no rubric', async () => {
    app = makeApp().app;
    const res = await get('?course_id=CS640', FAC2);
    expect(res.body.grading_status_counts.no_rubric).toBe(3);
  });

  it('lets an admin read any report', async () => {
    expect((await get('?course_id=CS640', ADMIN)).status).toBe(200);
    expect((await get('?lab_id=lab_ai', ADMIN)).status).toBe(200);
  });

  it('requires exactly one known course_id or lab_id', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('?course_id=CS501&lab_id=lab_ai')).status).toBe(400);
    expect((await get('?course_id=CS999')).status).toBe(404);
    expect((await get('?lab_id=lab_none')).status).toBe(404);
  });
});
