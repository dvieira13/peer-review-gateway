/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file holds GET /api/v1/evaluations/reports, one consolidated JSON report per course or lab (decision 8) with section, min-score and sort filters. PA3 (S5, S6, S7): only admin and faculty_instructor may call it (403 otherwise); a faculty_instructor gets a report only for a course or lab they teach according to src/mock (404 with the unknown-scope body otherwise); included reviews are decrypted for the response and peer reviewer ids are hidden from non-admins.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; covered by test/reports.test.ts and test/authorization.test.ts.
 * Confidence: Medium-high. Tested with MemoryStore; the author has not reviewed the PA3 changes.
 */
import { Router } from 'express';
import { allow, isAdmin, teachesCourse, teachesLab } from '../auth/authorize';
import { principalOf } from '../auth/jwt';
import type { FieldCipher } from '../crypto/fieldCipher';
import { openReview } from '../crypto/reviewFields';
import { badRequest, notFound } from '../errors';
import { presentReview } from '../domain/presenters';
import { aggregateRole } from '../domain/scoring';
import type { Review } from '../domain/types';
import { queryEnum, queryMinScore, queryString } from '../domain/validation';
import { findCourse } from '../mock/courses';
import { findLab } from '../mock/labs';
import { PROJECTS } from '../mock/projects';
import type { EvaluationStore } from '../store/store';

type GradingStatus = 'no_rubric' | 'not_started' | 'in_progress' | 'graded';

function gradingStatus(rubricId: string | null, reviews: Review[]): GradingStatus {
  if (!rubricId) return 'no_rubric';
  if (reviews.length === 0) return 'not_started';
  return reviews.some((r) => r.reviewer_role === 'faculty_instructor') ? 'graded' : 'in_progress';
}

export function reportsRouter(store: EvaluationStore, cipher: FieldCipher): Router {
  const router = Router();

  router.get('/', allow('reports.read'), async (req, res) => {
    const principal = principalOf(res);
    const q = req.query as Record<string, unknown>;
    const courseId = queryString(q, 'course_id');
    const labId = queryString(q, 'lab_id');
    if ((courseId === undefined) === (labId === undefined)) {
      throw badRequest('Exactly one of course_id or lab_id is required');
    }
    const section = queryString(q, 'section');
    // min_score keeps projects whose faculty_instructor mean is at least this value.
    const minScore = queryMinScore(q);
    const sort = queryEnum(q, 'sort', ['project_id', 'faculty_mean', 'peer_mean'] as const) ?? 'project_id';
    const order = queryEnum(q, 'order', ['asc', 'desc'] as const) ?? 'asc';
    const includeReviews = queryEnum(q, 'include_reviews', ['true', 'false'] as const) === 'true';

    // S5/S6: a course or lab the caller does not teach looks exactly like one that does not exist.
    let scope: { type: 'course' | 'lab'; id: string; name: string };
    if (courseId !== undefined) {
      const course = findCourse(courseId);
      if (!course || !(isAdmin(principal) || teachesCourse(principal, course.id))) throw notFound('Course not found');
      scope = { type: 'course', id: course.id, name: course.title };
    } else {
      const lab = findLab(labId as string);
      if (!lab || !(isAdmin(principal) || teachesLab(principal, lab.id))) throw notFound('Lab not found');
      scope = { type: 'lab', id: lab.id, name: lab.name };
    }

    const projects = PROJECTS.filter((p) => (scope.type === 'course' ? p.course_id : p.lab_id) === scope.id).filter(
      (p) => (section === undefined ? true : p.section === section),
    );
    const allReviews = await store.listReviews(projects.map((p) => p.id));

    let rows = await Promise.all(
      projects.map(async (p) => {
        const rubricId = await store.getBoundRubricId(p.id);
        const reviews = allReviews.filter((r) => r.project_id === p.id);
        return {
          project_id: p.id,
          title: p.title,
          course_id: p.course_id,
          section: p.section,
          lab_id: p.lab_id,
          rubric_id: rubricId,
          grading_status: gradingStatus(rubricId, reviews),
          faculty_instructor: aggregateRole(reviews, 'faculty_instructor'),
          student_peer: aggregateRole(reviews, 'student_peer'),
          // The caller teaches this course or lab (or is admin), so every review here is readable.
          ...(includeReviews ? { reviews: reviews.map((r) => presentReview(openReview(r, cipher), principal)) } : {}),
        };
      }),
    );

    if (minScore !== undefined) {
      rows = rows.filter((r) => r.faculty_instructor.mean_score !== null && r.faculty_instructor.mean_score >= minScore);
    }
    const key = (r: (typeof rows)[number]): number | string =>
      sort === 'faculty_mean'
        ? (r.faculty_instructor.mean_score ?? -1)
        : sort === 'peer_mean'
          ? (r.student_peer.mean_score ?? -1)
          : r.project_id;
    rows.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      const cmp = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : String(ka).localeCompare(String(kb));
      return order === 'asc' ? cmp : -cmp;
    });

    const included = new Set(rows.map((r) => r.project_id));
    const includedReviews = allReviews.filter((r) => included.has(r.project_id));
    const statusCounts: Record<GradingStatus, number> = { no_rubric: 0, not_started: 0, in_progress: 0, graded: 0 };
    for (const r of rows) statusCounts[r.grading_status] += 1;

    const report = {
      report_type: scope.type,
      [`${scope.type}_id`]: scope.id,
      name: scope.name,
      filters: { section: section ?? null, min_score: minScore ?? null, sort, order },
      generated_at: new Date().toISOString(),
      project_count: rows.length,
      grading_status_counts: statusCounts,
      // Composite blocks across all included projects, still separated by role.
      totals: {
        faculty_instructor: aggregateRole(includedReviews, 'faculty_instructor'),
        student_peer: aggregateRole(includedReviews, 'student_peer'),
      },
      projects: rows,
    };
    res
      .set('Content-Disposition', `attachment; filename="evaluation-report-${scope.type}-${scope.id}.json"`)
      .json(report);
  });

  return router;
}
