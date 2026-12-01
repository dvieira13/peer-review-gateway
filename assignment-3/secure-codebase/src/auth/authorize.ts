/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S5 and S6, CWE-639: the authorization policy. One explicit table of the roles allowed per endpoint (anything not listed is refused with 403), and the record-level rules for reviews, summaries and reports, using teaching and membership data from src/mock only (never from token claims).
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/authorization.test.ts, test/reviews.test.ts, test/reports.test.ts and test/summary.test.ts; npm test run by Claude Code on 2026-11-30 passed.
 * Confidence: Medium. Every rule in the prompt has a test, but the policy choices noted in the README (student summary limited to the student's own project, teaching faculty reading but not changing others' reviews) have not been confirmed by the author.
 */
import type { RequestHandler } from 'express';
import { forbidden } from '../errors';
import type { Review, ReviewerRole } from '../domain/types';
import { findCourse } from '../mock/courses';
import { findLab } from '../mock/labs';
import type { MockProject } from '../mock/projects';
import { principalOf, type Principal, type Role } from './jwt';

const ALL_ROLES = ['admin', 'faculty_instructor', 'student_peer'] as const satisfies readonly Role[];

/**
 * S5: the roles that may call each endpoint. Deny by default: a role that is not listed for an
 * endpoint gets 403, and every route must name its entry here (the type only allows these keys).
 * Record-level checks for the single-record and list endpoints follow in the route handlers.
 */
export const ENDPOINT_ROLES = {
  'rubrics.list': ALL_ROLES,
  'rubrics.read': ALL_ROLES,
  'rubrics.create': ['admin', 'faculty_instructor'],
  'rubrics.update': ['admin', 'faculty_instructor'],
  'rubrics.delete': ['admin', 'faculty_instructor'],
  'reviews.create': ['faculty_instructor', 'student_peer'],
  'reviews.list': ALL_ROLES,
  'reviews.read': ALL_ROLES,
  'reviews.update': ALL_ROLES,
  'reviews.delete': ALL_ROLES,
  'projects.summary': ALL_ROLES,
  'reports.read': ['admin', 'faculty_instructor'],
} as const satisfies Record<string, readonly Role[]>;
export type Endpoint = keyof typeof ENDPOINT_ROLES;

const hasRole = (p: Principal, role: Role): boolean => p.roles.includes(role);
export const isAdmin = (p: Principal): boolean => hasRole(p, 'admin');

/**
 * Route middleware: authenticate first (app.ts), then check the caller's role for this endpoint.
 * Typed with string route params so the handler that follows keeps string-typed req.params.
 */
export function allow(endpoint: Endpoint): RequestHandler<Record<string, string>> {
  const allowed: readonly Role[] = ENDPOINT_ROLES[endpoint];
  return (_req, res, next) => {
    const principal = principalOf(res);
    if (!principal.roles.some((r) => allowed.includes(r))) return next(forbidden());
    next();
  };
}

/**
 * The review type comes from the token role. A token with both reviewer roles is ambiguous and
 * one with neither cannot review; both return null and the route answers 403.
 */
export function reviewerRoleOf(p: Principal): ReviewerRole | null {
  const fac = hasRole(p, 'faculty_instructor');
  const stu = hasRole(p, 'student_peer');
  if (fac === stu) return null;
  return fac ? 'faculty_instructor' : 'student_peer';
}

/** Teaching comes only from src/mock/courses.ts and src/mock/labs.ts. */
export function teachesCourse(p: Principal, courseId: string): boolean {
  return hasRole(p, 'faculty_instructor') && (findCourse(courseId)?.instructor_ids.includes(p.sub) ?? false);
}
export function teachesLab(p: Principal, labId: string): boolean {
  return hasRole(p, 'faculty_instructor') && (findLab(labId)?.instructor_ids.includes(p.sub) ?? false);
}
export function teachesProject(p: Principal, project: MockProject): boolean {
  return teachesCourse(p, project.course_id) || teachesLab(p, project.lab_id);
}

const isAuthor = (p: Principal, review: Review): boolean => review.reviewer_id === p.sub;

/** Read one review: its author, a faculty_instructor who teaches the project, or admin. */
export function canReadReview(p: Principal, review: Review, project: MockProject): boolean {
  return isAdmin(p) || isAuthor(p, review) || teachesProject(p, project);
}

/** Update or delete one review: its author or admin. */
export function canModifyReview(p: Principal, review: Review): boolean {
  return isAdmin(p) || isAuthor(p, review);
}

/**
 * Aggregated summary: admin, teaching faculty, or a student_peer who is a member of the project
 * (the summary is the student's own feedback; other projects' summaries are not theirs to read).
 */
export function canReadSummary(p: Principal, project: MockProject): boolean {
  return (
    isAdmin(p) || teachesProject(p, project) || (hasRole(p, 'student_peer') && project.member_ids.includes(p.sub))
  );
}

/** A student_peer reviewer_id is shown only to its author and to admin. */
export function canSeeReviewerId(p: Principal, review: Review): boolean {
  return review.reviewer_role !== 'student_peer' || isAdmin(p) || isAuthor(p, review);
}
