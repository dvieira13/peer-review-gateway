# PA3 PROMPT ARCHITECTURE (prompt-architecture.md)

Student Name: Dylan Vieira
Assigned Domain Module: Domain 3: Peer Review & Evaluation Gateway
Core Technology Stack: Node.js 24 / TypeScript / Express 5 / PostgreSQL 17
Own Repository URL: https://github.com/dvieira13/peer-review-gateway
Peer Repository URL (your fork or copy, where pa3-measured is tagged): [Insert URL]
Peer Domain Module and Stack: [e.g., Domain 1: Project Artifact & Repository Indexer, Node.js / TypeScript]

================================================================================

AI DELIVERABLE METADATA BLOCK

================================================================================

Conceptual AI Contribution to this document: [e.g., ~40%]
Summary of design-aid prompts: [One or two sentences]
Chat share link(s) or appendix path in ./.ai_logs/: [Insert link or path]

================================================================================

SECTION 1: ENGINE AND RUN METADATA

================================================================================

1.1 Engine and Model

| Field | Value |
|---|---|
| Agent tool and version | Claude Code 2.1.325 (PA1 recorded 2.1.317; the tool auto-updated, and auto-update is now disabled in `.claude/settings.json`) <<REVIEW: confirm the version in the saved transcripts after the run>> |
| Engine / provider | Anthropic |
| Model string | `claude-opus-5-5`, pinned in `.claude/settings.json` <<REVIEW: confirm against the model field in the transcripts after the run>> |
| Operational mode | Default permission mode (the agent asks before any action not on the allow list), running locally on Windows with no Docker sandbox. Allowed without asking: Read, Edit, Write, and `npm` typecheck, test, build and install, limited to `assignment-3/secure-codebase` (`.claude/settings.json`, commit a1578dd). Denied: `git commit`, `git push`, `curl`, `rm -rf`, reading `.env`. The agent is allowed to run npm install only inside secure-codebase so that it can add a maintained JWT library instead of writing its own RS256/ES256 verification. I chose this because hand-written signature checks are vulnerable to subtle flaws, and I review the chosen package in package.json and package-lock.json and validate it with the Semgrep, Trivy and SonarQube scans. |
| Hyperparameters changed from PA1 Agent_environment.md | None. The model, the default effort setting and the provider defaults are the same as in `Agent_environment.md`. |

1.2 Test/Production Generation Order

Order used: Test-first
Brief reason: The agent first updates the PA2 integration tests for authentication and writes negative tests (like forged token, another user's review, lower role), then writes the code. This way it has a target that can be checked within one session. The risk is tests written to fit its own code, so I check the result with scans and my own negative tests.

1.3 Iteration Count (measured run, maximum 2 per repository)

| Repository | Starting tag | Iterations used | Ending tag | Build result at pa3-measured |
|---|---|---|---|---|
| Own | assignment-2 (baseline commit 44cee7f) | [1 or 2] | pa3-measured | [Builds / Broken by agent] |
| Peer | [Peer's PA2 release tag] | [1 or 2] | pa3-measured | [Builds / Broken by agent] |

================================================================================

SECTION 2: REMEDIATION SCOPE

================================================================================

2.1 Confirmed CWEs (all of them, from your sast-triage-report.md; add rows as needed)

| # | CWE ID | Location (file / endpoint) | Short description |
|---|---|---|---|
| 1 | CWE-306 | `src/app.ts` (routers registered with no authentication middleware); every rubric and review endpoint | No authentication: identity and role come from `reviewer_id` and `reviewer_role` in the request body (V1) |
| 2 | CWE-639 | `src/routes/projects.ts` (`requireReview`), `src/store/pgStore.ts`; PUT and DELETE `/api/v1/evaluations/projects/{project_id}/reviews/{review_id}` | Review update and delete never compare the caller with the review's owner (V2) |
| 3 | CWE-204 | `src/routes/projects.ts` (reviewer checks at review creation), `src/errors.ts`, unique constraint `reviews_project_reviewer_key` in `src/store/pgStore.ts` | Different 409 and 422 responses reveal who reviewed, who is a project member and which ids exist (V3) |
| 4 | CWE-1284 | `src/domain/validation.ts` (weight check), `src/domain/scoring.ts` (`computeOverallScore`), `src/errors.ts` (error logging) | Unbounded rubric weights give silent wrong grades or 500 errors, and the error log writes the reviewer id (V4) |

2.2 STRIDE Threats (exactly 3, from your security-analysis.md)

| # | STRIDE category | DFD component | One-line risk rationale |
|---|---|---|---|
| T1 (T-09) | R (Repudiation) | P4 Store (related: D3 Application log) | Changes to rubrics and reviews carry no verified actor, so a changed or deleted grade (like in V2) can't be attributed to anyone. |
| T2 (T-16) | D (Denial of service) | P1 HTTP and routing | Without a request budget, a flood of requests could exhaust database connections or fill the log. This was a hypothesis in PA2, and was not tested. |
| T3 (T-07) | T, I (Tampering, Information disclosure) | D1 PostgreSQL | The database password sits in docker-compose.yml, so anyone with it can read or change all reviews. This was not tested in PA2. |

================================================================================

SECTION 3: SECURE-BY-DESIGN PROMPT ARCHITECTURE

================================================================================

Record the prompts exactly as given to the agent. Sections 3.1 to 3.3 are applied unchanged to both repositories. Section 3.4 is the one labeled service-context section, and it is the only part that may differ between repositories. Section 3.5 records the scan output added in iteration 2, if used.

3.1 System / Role Prompt

[STUDENT PROMPT TEXT HERE]

3.2 Security Constraints

Show where your prompt covers each minimum requirement.

| Requirement | Prompt section / line that enforces it |
|---|---|
| (1) RS256 or ES256 verification with algorithm allowlist (reject "none" and HS256) | [ ] |
| (2) exp, iss, and aud claim validation | [ ] |
| (3) Row-level authorization on the primary resource | [ ] |
| (4) Application-layer encryption of the sensitive field, key from environment variable, never committed | [ ] |
| (5) Input validation on all write endpoints | [ ] |
| Remediation of each CWE in 2.1 | [ ] |
| Mitigation of each threat in 2.2 | [ ] |

[STUDENT PROMPT TEXT HERE]

3.3 Output and Verification Constraints

(e.g., required tests, Docker Compose build, PA2 integration tests updated for authentication, file header and commit tag rules)

[STUDENT PROMPT TEXT HERE]

3.4 Service-Context Section (the only labeled section that changes per repository)

Include that repository's domain, stack, primary resource, and designated sensitive field (see PA3_domain_security_definitions.md in the Google Drive folder).

3.4.a Own repository

[STUDENT SERVICE-CONTEXT TEXT HERE]

3.4.b Peer repository

[STUDENT SERVICE-CONTEXT TEXT HERE]

3.5 Iteration 2 Input (if used)

Iteration 2 may add only the scan output from iteration 1. State what was added.

| Repository | Scan output added (tool, file or excerpt location) |
|---|---|
| Own | [ ] |
| Peer | [ ] |

================================================================================

SECTION 4: MEASURED RUN LOG

================================================================================

One row per iteration per repository.

| Date | Repository | Iteration | Agent stop reason | Scan tool(s) | Findings before / after | Notes |
|---|---|---|---|---|---|---|
| [2026-xx-xx] | Own | 1 | [ ] | [Semgrep, SonarQube, Trivy] | [ ] | [ ] |
| [2026-xx-xx] | Peer | 1 | [ ] | [Semgrep] | [ ] | [ ] |

================================================================================

SECTION 5: POST-MEASURED HARDENING (OWN REPOSITORY ONLY)

================================================================================

Summarize changes made after the pa3-measured tag and how they were made (AI, HUMAN, or HYBRID commits).

| Commit tag | Change | Reason |
|---|---|---|
| [HUMAN: / HYBRID: / AI:] | [ ] | [ ] |
