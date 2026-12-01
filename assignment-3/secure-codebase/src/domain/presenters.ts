/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file shapes API responses, and is the single place that strips reviewer_id from student_peer reviews (decision 6). PA3: a student_peer reviewer_id is now returned to its author and to admin, and hidden from everyone else.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; reviewer_id visibility asserted in test/reviews.test.ts and test/reports.test.ts.
 * Confidence: Medium-high. Small and tested; the author has not reviewed the PA3 changes.
 */
import { canSeeReviewerId } from '../auth/authorize';
import type { Principal } from '../auth/jwt';
import type { Review, Rubric } from './types';

export function presentRubric(rubric: Rubric, boundProjectIds: string[]) {
  return {
    id: rubric.id,
    name: rubric.name,
    description: rubric.description,
    scope: rubric.scope,
    sections: rubric.sections,
    bound_project_ids: boundProjectIds,
    in_use: boundProjectIds.length > 0,
    created_at: rubric.created_at,
    updated_at: rubric.updated_at,
  };
}

export type ReviewResponse = Omit<Review, 'reviewer_id'> & { reviewer_id?: string };

/** Decision 6 (PA3): a student_peer reviewer_id is returned only to its author and to admin. */
export function presentReview(review: Review, viewer: Principal): ReviewResponse {
  const { reviewer_id, ...rest } = review;
  return canSeeReviewerId(viewer, review) ? { ...rest, reviewer_id } : rest;
}
