/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file holds the /api/v1/evaluations/projects/{project_id} routes (summary with separate faculty/peer blocks, and review submit/list/read/update/delete with verification constraints). PA3 (CWE-306, CWE-639, CWE-204, S4 to S8): the reviewer and review type come from the verified token, every route checks the caller's role, every single-review read, update and delete checks the caller against that review (404 with the not-found body when refused), lists return only readable reviews, a duplicate review and a review of the caller's own project get one uniform 409, and comments/feedback are encrypted before storage and decrypted only for returned reviews.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; covered by test/reviews.test.ts, test/summary.test.ts, test/authorization.test.ts and test/security.test.ts.
 * Confidence: Medium-high. Every rule has a test; PgStore paths were not run against a database in this session.
 */
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  allow,
  canModifyReview,
  canReadReview,
  canReadSummary,
  reviewerRoleOf,
} from '../auth/authorize';
import { principalOf } from '../auth/jwt';
import type { FieldCipher } from '../crypto/fieldCipher';
import { openReview, sealReview } from '../crypto/reviewFields';
import { DuplicateReviewError, forbidden, notFound, reviewNotAccepted, unprocessable } from '../errors';
import { presentReview } from '../domain/presenters';
import { aggregateRole, allCriteria, computeOverallScore } from '../domain/scoring';
import { REVIEWER_ROLES, type Review, type Rubric } from '../domain/types';
import {
  assertEmptyBody,
  isUuid,
  parseReviewInput,
  parseReviewUpdate,
  queryEnum,
  queryMinScore,
  type ScoreInput,
} from '../domain/validation';
import { findProject, type MockProject } from '../mock/projects';
import type { EvaluationStore } from '../store/store';

// S6: one body for "does not exist" and "not yours", so a refusal does not reveal existence.
const projectNotFound = () => notFound('Project not found');
const reviewNotFound = () => notFound('Review not found');

function requireProject(id: string): MockProject {
  const project = findProject(id);
  if (!project) throw projectNotFound();
  return project;
}

/** Every criterion of the rubric must be scored exactly once, within 0..max_points. */
function assertScoresMatchRubric(rubric: Rubric, scores: ScoreInput[]): void {
  const errors: string[] = [];
  const criteria = new Map(allCriteria(rubric).map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const s of scores) {
    const c = criteria.get(s.criterion_id);
    if (!c) {
      errors.push(`criterion ${s.criterion_id} is not part of rubric ${rubric.id}`);
      continue;
    }
    if (seen.has(s.criterion_id)) errors.push(`criterion ${s.criterion_id} is scored more than once`);
    seen.add(s.criterion_id);
    if (s.points > c.max_points) {
      errors.push(`criterion ${s.criterion_id}: points ${s.points} exceed max_points ${c.max_points}`);
    }
  }
  for (const id of criteria.keys()) {
    if (!seen.has(id)) errors.push(`criterion ${id} has no score`);
  }
  if (errors.length > 0) throw unprocessable('Scores do not match the rubric', errors);
}

export function projectsRouter(store: EvaluationStore, cipher: FieldCipher): Router {
  const router = Router();

  async function governingRubric(projectId: string): Promise<Rubric | null> {
    const rubricId = await store.getBoundRubricId(projectId);
    return rubricId ? store.getRubric(rubricId) : null;
  }

  /** Loads a stored (still encrypted) review by project and id; 404 if absent or malformed. */
  async function findReview(projectId: string, reviewId: string): Promise<Review> {
    const review = isUuid(reviewId) ? await store.getReview(projectId, reviewId) : null;
    if (!review) throw reviewNotFound();
    return review;
  }

  router.get('/:project_id/summary', allow('projects.summary'), async (req, res) => {
    const principal = principalOf(res);
    const project = requireProject(req.params.project_id);
    if (!canReadSummary(principal, project)) throw projectNotFound();
    const rubric = await governingRubric(project.id);
    // Aggregates use scores only; comments and feedback stay encrypted here.
    const reviews = await store.listReviews([project.id]);
    // Decision 7: two separate blocks, never combined into one score.
    res.json({
      project_id: project.id,
      title: project.title,
      course_id: project.course_id,
      section: project.section,
      lab_id: project.lab_id,
      rubric_id: rubric?.id ?? null,
      faculty_instructor: aggregateRole(reviews, 'faculty_instructor', rubric ?? undefined),
      student_peer: aggregateRole(reviews, 'student_peer', rubric ?? undefined),
    });
  });

  router.post('/:project_id/reviews', allow('reviews.create'), async (req, res) => {
    const principal = principalOf(res);
    // The review type is the caller's token role (S4); an ambiguous token cannot review.
    const reviewerRole = reviewerRoleOf(principal);
    if (!reviewerRole) throw forbidden();
    const project = requireProject(req.params.project_id);
    const input = parseReviewInput(req.body);

    const rubric = await governingRubric(project.id);
    if (!rubric) throw unprocessable(`Project ${project.id} has no governing rubric`);
    if (input.rubric_id !== rubric.id) {
      throw unprocessable(`rubric_id must be ${rubric.id}, the rubric that governs project ${project.id}`);
    }
    assertScoresMatchRubric(rubric, input.scores);
    const overall_score = computeOverallScore(rubric, input.scores);

    // CWE-204: same response as a duplicate review (below), so membership is not revealed.
    if (reviewerRole === 'student_peer' && project.member_ids.includes(principal.sub)) throw reviewNotAccepted();

    const now = new Date().toISOString();
    const review: Review = {
      id: randomUUID(),
      project_id: project.id,
      rubric_id: rubric.id,
      // S5: the owner is the verified token sub, stored in the existing reviewer_id column.
      reviewer_id: principal.sub,
      reviewer_role: reviewerRole,
      scores: input.scores,
      comments: input.comments,
      overall_score,
      created_at: now,
      updated_at: now,
    };
    try {
      await store.createReview(sealReview(review, cipher));
    } catch (e) {
      if (e instanceof DuplicateReviewError) throw reviewNotAccepted();
      throw e;
    }
    res.locals.auditTarget = `${project.id}/${review.id}`;
    res
      .status(201)
      .location(`/api/v1/evaluations/projects/${project.id}/reviews/${review.id}`)
      .json(presentReview(review, principal));
  });

  router.get('/:project_id/reviews', allow('reviews.list'), async (req, res) => {
    const principal = principalOf(res);
    const project = requireProject(req.params.project_id);
    const q = req.query as Record<string, unknown>;
    const minScore = queryMinScore(q);
    const role = queryEnum(q, 'reviewer_role', REVIEWER_ROLES);
    const sort = queryEnum(q, 'sort', ['created_at', 'overall_score'] as const) ?? 'created_at';
    const order = queryEnum(q, 'order', ['asc', 'desc'] as const) ?? 'asc';

    // S5: only the reviews this caller may read, before any filter or sort.
    let reviews = (await store.listReviews([project.id])).filter((r) => canReadReview(principal, r, project));
    if (minScore !== undefined) reviews = reviews.filter((r) => r.overall_score >= minScore);
    if (role) reviews = reviews.filter((r) => r.reviewer_role === role);
    reviews.sort((a, b) => {
      const cmp =
        sort === 'overall_score' ? a.overall_score - b.overall_score : a.created_at.localeCompare(b.created_at);
      return order === 'asc' ? cmp : -cmp;
    });
    res.json({
      project_id: project.id,
      count: reviews.length,
      data: reviews.map((r) => presentReview(openReview(r, cipher), principal)),
    });
  });

  router.get('/:project_id/reviews/:review_id', allow('reviews.read'), async (req, res) => {
    const principal = principalOf(res);
    const project = requireProject(req.params.project_id);
    const review = await findReview(project.id, req.params.review_id);
    // CWE-639 / S6: checked against this record; refusal looks exactly like "not found".
    if (!canReadReview(principal, review, project)) throw reviewNotFound();
    res.json(presentReview(openReview(review, cipher), principal));
  });

  router.put('/:project_id/reviews/:review_id', allow('reviews.update'), async (req, res) => {
    const principal = principalOf(res);
    const project = requireProject(req.params.project_id);
    const existing = await findReview(project.id, req.params.review_id);
    if (!canModifyReview(principal, existing)) throw reviewNotFound();
    const input = parseReviewUpdate(req.body, existing);
    const rubric = await store.getRubric(existing.rubric_id);
    if (!rubric) throw unprocessable('The rubric of this review no longer exists');
    assertScoresMatchRubric(rubric, input.scores);
    const updated: Review = {
      ...existing,
      scores: input.scores,
      comments: input.comments,
      overall_score: computeOverallScore(rubric, input.scores),
      updated_at: new Date().toISOString(),
    };
    // The store only updates the row if it still belongs to the same reviewer.
    if (!(await store.updateReview(sealReview(updated, cipher)))) throw reviewNotFound();
    res.json(presentReview(updated, principal));
  });

  router.delete('/:project_id/reviews/:review_id', allow('reviews.delete'), async (req, res) => {
    const principal = principalOf(res);
    assertEmptyBody(req.body);
    const project = requireProject(req.params.project_id);
    const existing = await findReview(project.id, req.params.review_id);
    if (!canModifyReview(principal, existing)) throw reviewNotFound();
    const deleted = await store.deleteReview(project.id, existing.id, existing.reviewer_id);
    if (!deleted) throw reviewNotFound();
    res.status(204).end();
  });

  return router;
}
