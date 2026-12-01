/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file defines the repository interface shared by the PostgreSQL store and the in-memory test store (decision 3). PA3 (CWE-639, T-09): review update and delete are conditioned on the reviewer that the route authorized, and the store appends audit events.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed.
 * Confidence: Medium-high. Interface only; both implementations compile against it.
 */
import type { AuditEvent } from '../audit/audit';
import type { Review, Rubric, ScopeType } from '../domain/types';

export type GuardedResult = 'ok' | 'not_found' | 'in_use';

export interface RubricFilter {
  scopeType?: ScopeType;
  scopeId?: string;
}

/**
 * Repository for rubrics, project-to-rubric bindings, reviews and the audit log.
 * Implementations must enforce: each project is bound to at most one rubric
 * (throw ProjectAlreadyBoundError), and one review per reviewer per project
 * (throw DuplicateReviewError). Review comments and feedback arrive already encrypted.
 */
export interface EvaluationStore {
  /** Inserts the rubric and binds the given projects to it, atomically. */
  createRubric(rubric: Rubric, projectIds: string[]): Promise<void>;
  getRubric(id: string): Promise<Rubric | null>;
  listRubrics(filter: RubricFilter): Promise<Rubric[]>;
  /** Replaces the rubric and its bindings only if no project is bound to it (decision 1). */
  updateRubricIfUnused(rubric: Rubric, projectIds: string[]): Promise<GuardedResult>;
  /** Deletes the rubric only if no project is bound to it (decision 1). */
  deleteRubricIfUnused(id: string): Promise<GuardedResult>;
  listBoundProjectIds(rubricId: string): Promise<string[]>;
  getBoundRubricId(projectId: string): Promise<string | null>;

  createReview(review: Review): Promise<void>;
  getReview(projectId: string, reviewId: string): Promise<Review | null>;
  listReviews(projectIds: string[]): Promise<Review[]>;
  /** Updates only if the stored row has the same project and reviewer_id as `review` (CWE-639). */
  updateReview(review: Review): Promise<boolean>;
  /** Deletes only if the stored row has this project and reviewer_id (CWE-639). */
  deleteReview(projectId: string, reviewId: string, reviewerId: string): Promise<boolean>;

  /** T-09: appends one audit record; records are never updated or deleted by the service. */
  appendAudit(event: AuditEvent): Promise<void>;
}
