/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file holds the static mock courses (no cross-service calls). PA3: adds instructor_ids, the only source of the teaching relationship used for authorization (never token claims): CS501 by fac_001, CS640 by fac_002, CS790 none.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; teaching rules asserted in test/authorization.test.ts and test/reports.test.ts.
 * Confidence: High. Static data copied from the prompt.
 */

export interface MockCourse {
  id: string;
  title: string;
  sections: string[];
  /** Faculty who teach the course; they may read its reviews, summaries and reports. */
  instructor_ids: readonly string[];
}

export const COURSES: readonly MockCourse[] = [
  { id: 'CS501', title: 'Secure Software Engineering', sections: ['A1', 'A2'], instructor_ids: ['fac_001'] },
  { id: 'CS640', title: 'Machine Learning Systems', sections: ['A1', 'A2'], instructor_ids: ['fac_002'] },
  // Upcoming course with no projects yet: a rubric scoped here binds no project,
  // so it is not "in use" (decision 1) and can still be updated or deleted.
  // No instructor is assigned yet, so only an admin can read its report.
  { id: 'CS790', title: 'Graduate Research Seminar', sections: ['A1'], instructor_ids: [] },
];

export const findCourse = (id: string): MockCourse | undefined => COURSES.find((c) => c.id === id);
