/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file holds the static mock research labs (no cross-service calls). PA3: adds instructor_ids, the only source of the lab teaching relationship used for authorization: lab_cybersec by fac_001, lab_ai by fac_002.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; lab teaching rules asserted in test/authorization.test.ts and test/reports.test.ts.
 * Confidence: High. Static data copied from the prompt.
 */

export interface MockLab {
  id: string;
  name: string;
  /** Faculty who teach (lead) the lab; they may read its projects' reviews, summaries and reports. */
  instructor_ids: readonly string[];
}

export const LABS: readonly MockLab[] = [
  { id: 'lab_cybersec', name: 'Cybersecurity Research Lab', instructor_ids: ['fac_001'] },
  { id: 'lab_ai', name: 'Applied AI Lab', instructor_ids: ['fac_002'] },
];

export const findLab = (id: string): MockLab | undefined => LABS.find((l) => l.id === id);
