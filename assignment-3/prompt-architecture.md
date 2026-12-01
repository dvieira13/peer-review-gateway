# PA3 PROMPT ARCHITECTURE (prompt-architecture.md)

Student Name: Dylan Vieira
Assigned Domain Module: Domain 3: Peer Review & Evaluation Gateway
Core Technology Stack: Node.js 24 / TypeScript / Express 5 / PostgreSQL 17
Own Repository URL: https://github.com/dvieira13/peer-review-gateway
Peer Repository URL (your fork or copy, where pa3-measured is tagged): https://github.com/dvieira13/cs763-project-assignment (branch pa3-peer, fork of sw-stephaniewang/cs763-project-assignment)
Peer Domain Module and Stack: Domain 4: Research Blog & Project Discussion Board, Python / FastAPI / SQLAlchemy / PostgreSQL 16

================================================================================

AI DELIVERABLE METADATA BLOCK

================================================================================

Conceptual AI Contribution to this document: ~55%. Claude (claude.ai chat, Claude Sonnet 5.5) drafted the prompt blocks and service-context wording from the PA3 domain definitions and my PA2 reports, and filled this document from the facts and results of my runs. I chose the design, ran both measured sessions, ran and checked the scans and tests myself, and reviewed and reworded the text. **[HUMAN REVIEW: set your own percentage; ~55% is my placeholder. Then delete this tag.]**
Summary of design-aid prompts: In one claude.ai chat I asked Claude to turn the PA3 requirements into a five-block prompt (role, requirements S1 to S9, working rules, service context, final report), to write the service-context text for both repositories, and to help read scan, test and CI output. The two measured runs themselves were Claude Code sessions (claude-opus-5-5), whose transcripts are in ./.ai_logs/.
Chat share link(s) or appendix path in ./.ai_logs/: https://claude.ai/share/5cf09fd2-4fdb-4649-999a-a7676f35bd22 (after the final Update); Claude Code transcripts in ./.ai_logs/

================================================================================

SECTION 1: ENGINE AND RUN METADATA

================================================================================

1.1 Engine and Model

| Field | Value |
|---|---|
| Agent tool and version | Claude Code 2.1.325 (PA1 recorded 2.1.317; the tool auto-updated, and auto-update is now disabled in `.claude/settings.json`) Own run confirmed in the saved transcript (assignment-3/.ai_logs/2026-11-30-win-b1d5952b.jsonl): all 442 version fields are 2.1.325. Peer run confirmed in its saved transcript (assignment-3/.ai_logs/2026-11-30-win-9566f984.jsonl): all 272 version fields are 2.1.325. |
| Engine / provider | Anthropic |
| Model string | `claude-opus-5-5`, pinned in `.claude/settings.json`. Own run confirmed in the same transcript: all 296 model fields are claude-opus-5-5. Peer run confirmed in its saved transcript: all 131 model fields are claude-opus-5-5. |
| Operational mode | Default permission mode (the agent asks before any action not on the allow list), running locally on Windows with no Docker sandbox. Allowed without asking: Read, Edit, Write, and `npm` typecheck, test, build and install, limited to `assignment-3/secure-codebase` (`.claude/settings.json`, commit a1578dd). Denied: `git commit`, `git push`, `curl`, `rm -rf`, reading `.env`. The agent is allowed to run npm install only inside secure-codebase so that it can add a maintained JWT library instead of writing its own RS256/ES256 verification. I chose this because hand-written signature checks are vulnerable to subtle flaws, and I review the chosen package in package.json and package-lock.json and validate it with the Semgrep, Trivy and SonarQube scans. The repository's CLAUDE.md is a minimal stub (commit 81e098d), so the pasted prompt is the only instruction source. |
| Hyperparameters changed from PA1 Agent_environment.md | None. The model, the default effort setting and the provider defaults are the same as in `Agent_environment.md`. |

1.2 Test/Production Generation Order

Order used: Test-first
Brief reason: The agent first updates the PA2 integration tests for authentication and writes negative tests (like forged token, another user's review, lower role), then writes the code. This way it has a target that can be checked within one session. The risk is tests written to fit its own code, so I check the result with scans and my own negative tests.

1.3 Iteration Count (measured run, maximum 2 per repository)

| Repository | Starting tag | Iterations used | Ending tag | Build result at pa3-measured |
|---|---|---|---|---|
| Own | assignment-2 (baseline commit 44cee7f) | 1 | pa3-measured (commit 06df49d) | Broken by agent. The type check, the tests (108) and the production build pass on Windows, but `npm ci` fails on Linux and in the Docker build, because the agent's lockfile is missing optional platform packages. Recorded, not repaired. |
| Peer | Assignment-2 (commit bb0007e) plus two facilitator-provided Docker files (commit c285953) | 1 | pa3-measured (commit 7433de7) | Builds. `docker compose build` of the app image finishes with the committed `.env.example` placeholders, and the 46 tests pass when I re-ran them. The full stack was not started, because the least-privilege database role was never created. |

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

```text
# SECTION 3.1: ROLE AND WORKING RULES

You are a security-oriented software engineer hardening an existing web service. The code in the working folder works but has no authentication or authorization. Your job is to resolve the specific weaknesses listed in the service-context section and to meet the five minimum security requirements in section 3.2. Do not add features, and do not refactor code unrelated to those goals.

Working rules:
1. Read the existing code, tests, Docker files and configuration before changing anything. Keep the existing architecture, naming, and styles. Keep the existing API paths and response shapes unless a requirement below forces a change to be made.
2. Work test-first: update the existing integration tests so that they send authenticated requests, add the negative tests described in section 3.3, run them and confirm that the new ones fail for the expected reason, and only then change production code until they pass.
3. Decide for yourself how to implement each requirement, but follow the constraints exactly as stated. Take preference of maintained libraries over hand-written security code. Never write your own cryptographic primitives or your own JWT parser.
4. Make no change outside the service folder named in the service-context section. Do not modify anything under .github/. Do not run git commit, git push, curl or any command that is not on your allow list. If a command is refused, tell me and continue with what you can do.
5. Never put a secret, key or real credential in any committed file. Only placeholders may appear in committed files.
6. Stop when the build, type check, and all tests pass, or when you cannot make progress. Then write the final report as described in section 3.3.
```

3.2 Security Constraints

Show where your prompt covers each minimum requirement.

| Requirement | Prompt section / line that enforces it |
|---|---|
| (1) RS256 or ES256 verification with algorithm allowlist (reject "none" and HS256) | 3.2, rules S1 and S2 |
| (2) exp, iss, and aud claim validation | 3.2, rule S3 |
| (3) Row-level authorization on the primary resource | 3.2, rules S4 to S6, and the role rules in 3.4.a |
| (4) Application-layer encryption of the sensitive field, key from environment variable, never committed | 3.2, rule S7, and the designated field in 3.4.a |
| (5) Input validation on all write endpoints | 3.2, rule S8 |
| Remediation of each CWE in 2.1 | 3.2, rule S9, and the weakness list in 3.4.a |
| Mitigation of each threat in 2.2 | 3.2, rule S9, and the threat list in 3.4.a |


```text
# SECTION 3.2: SECURITY CONSTRAINTS

These rules are mandatory. Each one must be implemented and tested.

S1. Token verification. Every endpoint, except the health check, requires an "Authorization: Bearer <JWT>" header. Verify the signature with a maintained JWT library. Do not decode a token without verifying it. Take the verification keys from a JSON Web Key Set (JWKS) fetched from the URL in the environment variable JWT_JWK_SET_URI, select the key by the token's "kid", cache the key set, and re-fetch it once when an unknown "kid" arrives. A missing, malformed, expired or invalid token gets 401 with a generic body and no detail about the reason.

S2. Algorithm allowlist. Allow only RS256 and ES256, set in one explicit list in code or configuration. Reject tokens whose "alg" is "none" or any HS* algorithm, and tokens whose "alg" is not in the list. Never choose the algorithm or the key type from the token itself, and never accept a shared secret as a verification key.

S3. Claims. Require and validate "exp" (reject expired tokens, allow at most 60 seconds of clock skew), "iss" (must equal the environment variable JWT_ISSUER exactly) and "aud" (must contain the environment variable JWT_AUDIENCE). For local development the mock token issuer uses iss "http://localhost:9000" and aud "cs763-api"; use those as documented example values in the README and .env.example, not as hidden defaults in code. The service must fail to start, or reject every request, if JWT_JWK_SET_URI, JWT_ISSUER or JWT_AUDIENCE is missing.

S4. Identity. The caller's identity is the "sub" claim and the caller's roles are the "roles" claim (a JSON array of strings). Never read identity or role from the request body, query string or headers other than the Authorization header. Remove any request field that carried identity or role, and reject it if a client still sends it.

S5. Authorization. Always authenticate first, then authorize. Deny by default: an endpoint or role that is not explicitly allowed is refused. Check the caller's role for every endpoint. For the primary resource, check the caller against the specific record on every read, update and delete of a single record, not only against a role. List and search endpoints must return only the records the caller may read. Store the owner's "sub" on every record when it is created, and take it from the verified token only.

S6. Refusal status. When a caller may not access a record, respond with 404 and the same body as for a record that does not exist, so that the response does not reveal whether the record exists. Use 403 only when the caller's role cannot use an endpoint at all. Use one consistent rule across the service and describe it in the README.

S7. Field encryption. Encrypt the designated sensitive field (named in the service-context section) in the service code before it is written to the database, and decrypt it only when returning it to a caller who is authorized to see it. Use AES-256-GCM from the platform's cryptography library, with a new random 96-bit nonce for every value, and store the nonce and the authentication tag with the ciphertext in one string that carries a version prefix. Read the 256-bit key from the environment variable FIELD_ENCRYPTION_KEY (base64). The service must refuse to start if the key is missing or not 32 bytes. Never commit a key: provide only a placeholder in .env.example, keep .env in .gitignore, and pass the variable to the container through Docker Compose. Do not log plaintext of the field or the key.

S8. Input validation. Every endpoint that writes data (POST, PUT, PATCH, DELETE) must validate its input before use: required fields, types, string lengths, numeric ranges, allowed values, and the shape of identifiers. Reject unknown fields. Keep the existing request size limit. Use parameterized queries only.

S9. CWEs and threats. Every weakness and every threat listed in the service-context section must be fixed or mitigated. Error responses must be uniform and must not reveal whether an identity, record or membership exists. Logs and error output must not contain identities, row data, keys or tokens. In your final report, state for each listed weakness and threat what you changed and which test shows it.
```

3.3 Output and Verification Constraints

(e.g., required tests, Docker Compose build, PA2 integration tests updated for authentication, file header and commit tag rules)

```text
# SECTION 3.3: OUTPUT AND VERIFICATION

1. Tests. Update every existing integration test to authenticate. The service must accept an injected key source (for example, through the same factory used to create the app) so that tests can sign tokens with a locally generated RS256 key pair and no network call. Add negative tests for: a token with alg "none"; a token signed with HS256; an expired token; a wrong "iss"; a wrong "aud"; a missing token; a valid token for a different user who tries to read, update and delete another user's record; a lower-privilege role that calls a restricted operation; and an invalid write payload for each write endpoint. Add a test showing that the designated field is stored encrypted in the data store and is returned in plaintext to an authorized caller.
2. Commands. Run the type check, the test suite, and the production build with the commands in the service-context section. All must pass. Report the exact commands and their results. Do not claim that a command passed unless you ran it.
3. Docker. You cannot run Docker. Keep the Dockerfile and docker-compose.yml valid and consistent with your changes: add the new environment variables (JWT_JWK_SET_URI, JWT_ISSUER, JWT_AUDIENCE, FIELD_ENCRYPTION_KEY) to the Compose service without real values, create .env.example with placeholders, and make sure .env is ignored by git and the Docker context. Keep the health check endpoint public so that the container health check still works.
4. File headers. Every file you create or change starts with a header comment containing these six fields: Tool, Prompt Summary, AI Contribution, Human Modifications, Verification, Confidence. Use the same format as the existing headers. Files that cannot contain comments (for example package.json) are exempt.
5. README. Add a section to the service README named "JWT and authorization reference". It must list, with file paths and line ranges, the JWT verification code, the algorithm allowlist, the claim checks, the authorization checks, the encryption and decryption code, and the fix for each weakness in the service-context section. It must also state the 403/404 rule and how to generate a key with an example command. Check the line ranges against the final files.
6. Git. Do not commit or push. Leave all changes in the working tree.
7. Final report. End the session with a report: the files you changed and why; the commands you ran and their results; for each requirement S1 to S9, each listed weakness and each listed threat, the file and test that cover it; and anything you did not finish, did not verify, or are unsure about. Do not describe unfinished work as finished.
```

3.4 Service-Context Section (the only labeled section that changes per repository)

Include that repository's domain, stack, primary resource, and designated sensitive field (see PA3_domain_security_definitions.md in the Google Drive folder).

3.4.a Own repository

```text
# SECTION 3.4: SERVICE CONTEXT

Service: Peer Review & Evaluation Gateway (Domain 3). Folder: assignment-3/secure-codebase. Stack: Node.js 24, TypeScript, Express 5, PostgreSQL 17, tested with Vitest and Supertest. The app is created by createApp({ store }) in src/app.ts, and the stores are src/store/pgStore.ts (PostgreSQL) and src/store/memoryStore.ts (tests).
Commands (use exactly this form): npm --prefix assignment-3/secure-codebase run typecheck; npm --prefix assignment-3/secure-codebase test; npm --prefix assignment-3/secure-codebase run build; npm --prefix assignment-3/secure-codebase install <package>.

API base: /api/v1/evaluations. Endpoints: rubrics (POST, GET list, GET one, PUT, DELETE at /rubrics), reviews (POST and GET list at /projects/{project_id}/reviews; GET, PUT, DELETE at /projects/{project_id}/reviews/{review_id}), the summary (GET /projects/{project_id}/summary) and the reports (GET /reports with course_id or lab_id). GET /health stays public.

Primary resource: Review, at /api/v1/evaluations/projects/{project_id}/reviews/{review_id}.
Designated sensitive field: the review's written comments (the "comments" field, and the "feedback" text in each criterion score). Scores and points are not encrypted, because the summary and the minimum-score filter need them. The service has no search over comments; do not add one.

Roles in tokens: admin, faculty_instructor, student_peer.
Role rules:
- A faculty_instructor or student_peer may submit a review. The review type (faculty evaluation or peer review) comes from the caller's token role, not from the request body. Remove reviewer_id and reviewer_role from the request body, and store the token "sub" in the existing reviewer_id column (renaming is not required). The existing rules stay: one review per reviewer per project, and a student_peer cannot review a project they are a member of.
- A reviewer may read, update and delete only their own reviews.
- A faculty_instructor who teaches the project's course or its lab may read all reviews for that project, the summary, and the reports for those courses and labs. Add the teaching relationship as static mock data in src/mock/courses.ts and src/mock/labs.ts (instructor_ids): CS501 and lab_cybersec are taught by fac_001; CS640 and lab_ai are taught by fac_002; CS790 has no instructor assigned. Membership and teaching data come only from this mock data, never from token claims.
- A student_peer cannot read other reviewers' raw reviews. A student_peer sees only their own reviews and the aggregated summary. The reviewer_id of a student_peer review is returned only to its author and to admin, never to anyone else (this changes the current behavior that hides it from everyone).
- An admin may read every review and report, and may delete or update any review.
- Only faculty_instructor or admin may create, update or delete rubrics. Any authenticated caller may read rubrics.
- List endpoints return only the reviews the caller may read.

Weaknesses to remediate (from my SAST triage report, all four):
1. CWE-306, missing authentication: src/app.ts registers the routers with no authentication, and identity and role come from reviewer_id and reviewer_role in the request body. Fix with S1 to S5.
2. CWE-639, no ownership check: src/routes/projects.ts (requireReview) and src/store/pgStore.ts look up a review by project id and review id only, so any caller can update or delete any review. Fix with S5 and S6.
3. CWE-204, observable response discrepancy: the 409 "already submitted", 422 "unknown reviewer_id", 422 "role does not match" and 422 "a student_peer cannot review a project they are a member of" responses reveal who reviewed, who is a member and which ids exist (src/routes/projects.ts, src/errors.ts, unique constraint reviews_project_reviewer_key). Fix by deriving the reviewer from the token and by returning uniform responses for these cases.
4. CWE-1284, improper validation of a specified quantity: src/domain/validation.ts accepts any finite weight above zero, so a weight of 1e308 overflows the score calculation in src/domain/scoring.ts and produces a wrong score or a 500 error, and src/errors.ts logs the failing row including the reviewer id. Fix by bounding weights, max_points and points, rejecting non-finite results before saving, and removing row data and identities from error logs.

Threats to mitigate (from my security analysis):
- T-09, repudiation: no verified actor is recorded for any change. Add an audit record (verified sub, action, target id, time) for rubric writes and for review create, update and delete, including denied requests. Do not store a peer reviewer's identity in a form that anyone but the reviewer and admin can read.
- T-16, denial of service: no request budget. Add rate limiting per client and request timeouts, in addition to the existing body size limit.
- T-07, database credential in docker-compose.yml: read the database credentials from environment variables, keep only placeholders in committed files, and describe a least-privilege database role in the README.
```

3.4.b Peer repository

```text
# SECTION 3.4: SERVICE CONTEXT

Service: Research Blog & Project Discussion Board (Domain 4). Folder: functional-codebase. Stack: Python, FastAPI 0.115, SQLAlchemy 2, psycopg 3, PostgreSQL 16, tested with pytest and the FastAPI TestClient. The app is app.main:app, in app/main.py, with models in app/models.py, request and response schemas in app/schemas.py, and the database setup in app/database.py. The tests are in tests/discussion_posts_integration.py and need the PostgreSQL service from docker-compose.yml, which I start before the session; you cannot start it.
Commands (run from functional-codebase): python -m pytest -q tests/discussion_posts_integration.py; python -m pip install <package>. This service has no separate type-check or build command, so skip those steps in section 3.3 and report the test result only.

API base: /api/v1/discussions. Endpoints: posts (POST and GET list at /posts; GET, PUT, DELETE at /posts/{post_id}), comments (POST and GET list at /posts/{post_id}/comments, with a JSON format and a plain-text export; GET, PUT, DELETE at /posts/{post_id}/comments/{comment_id}), reports (POST /posts/{post_id}/report and POST /posts/{post_id}/comments/{comment_id}/report), moderation (PUT /moderation/posts/{post_id} and PUT /moderation/posts/{post_id}/comments/{comment_id}) and the scope timeline (GET /scopes/{scope_type}/{scope_id}/timeline). There is no health endpoint. The interactive documentation (/docs, /redoc and /openapi.json) may stay public for local development.

Primary resource: the root post, at /api/v1/discussions/posts/{post_id}, and its comments.
Designated sensitive field: the moderation note, which is the reason a moderator records when hiding or reactivating a post or comment. The service has no such field: add moderation_note and moderator_sub to posts and to comments, and let the existing moderation endpoints accept an optional note. Post and comment bodies, titles, tags and author handles stay unencrypted, because the service searches and filters over them.

Roles in tokens: admin, faculty_instructor, student. Remove the X-Moderator-Role header, which a caller can set to any value, and take the role from the token.
Role rules:
- Any authenticated caller may create posts and comments and may read active content.
- Store the token "sub" as author_sub on every post and comment when it is created. The author_handle stays a display name that the client may send. Never take the owner from the request body.
- Only the author (author_sub) or admin may update or delete a post or a comment.
- Only faculty_instructor or admin may create a post in the "Academic Announcements" category, and only faculty_instructor or admin may change moderation state (active, reported, hidden_by_moderator) or record a moderation note.
- Content in the state hidden_by_moderator is returned only to its author, faculty_instructor and admin. This applies to single reads, lists, searches, timelines and the comment export.
- The moderation note and moderator_sub are returned, decrypted, only to faculty_instructor and admin. They are never returned to anyone else, including the author.
- Membership and scope data (which project belongs to which course or lab) come only from the tables the service already has, never from token claims.

Weaknesses to remediate (from the repository's SAST triage report, all three):
1. CWE-862, missing authorization: update_discussion_post and delete_discussion_post in app/main.py change or remove a post without checking the caller, and the comment update and delete handlers follow the same pattern. Fix with S1 to S6.
2. CWE-770, no limits: list_discussion_comments in app/main.py loads every matching comment into memory and builds the whole text export in one response. Fix by paginating the JSON list, bounding the page size, and capping the size of the text export.
3. CWE-798, hard-coded credentials: DEFAULT_DATABASE_URL in app/database.py contains a fixed username and password and is used whenever DATABASE_URL is unset. Fix by removing the fallback so that the service refuses to start without DATABASE_URL, and by reading credentials from environment variables in docker-compose.yml and docker-compose.app.yml (the second file was added for the PA3 setup), keeping only placeholders in committed files. Update the tests and the README so that they set DATABASE_URL.

Threats to mitigate (from the repository's security analysis, STRIDE matrix):
- Repudiation: sensitive changes carry no verified actor. Record the verified sub, action, target, time and outcome for post and comment edits, deletions and moderation changes, with the previous and new moderation state for moderation, including denied requests.
- Denial of service: nothing limits the request rate or the response size. Add rate limiting per client and request timeouts, and apply the response-size bounds from weakness 2.
- Tampering and information disclosure at PostgreSQL: the API connects with a privileged shared account. Read the credentials from environment variables as in weakness 3, and describe in the README a least-privilege database role for the API and a separate role for schema changes.

*Source note (added after the measured run; not part of the prompt text): the weaknesses come from the peer's own `sast-triage-report.md` and the threats from the STRIDE matrix in her `security-analysis.md`. The template says to use my own Semgrep run and not her `security-analysis.md`; my Semgrep runs on her Assignment 2 tag found 0 findings, so I did not follow that rule (see cross_service_remediation_analysis.md, Section 3).*
```

3.5 Iteration 2 Input (if used)

Iteration 2 may add only the scan output from iteration 1. State what was added.

| Repository | Scan output added (tool, file or excerpt location) |
|---|---|
| Own | None. Iteration 2 was not used. The measured run stopped after iteration 1, because Semgrep and Trivy reported no findings, so there was no scan output to add. |
| Peer | None. Iteration 2 was not used. The measured run stopped after iteration 1. |

================================================================================

SECTION 4: MEASURED RUN LOG

================================================================================

One row per iteration per repository.

| Date | Repository | Iteration | Agent stop reason | Scan tool(s) | Findings before / after | Notes |
|---|---|---|---|---|---|---|
| 2026-11-30 | Own | 1 | The agent finished on its own after its final report (type check, 108 tests and build passed; Docker not run, as instructed). | Semgrep (1144 rules, 24 files), Trivy filesystem scan. SonarQube did not run (its `npm ci` step failed). | Before: 4 triaged CWEs (V1 to V4) in the PA2 baseline. After: 0 Semgrep findings, 0 Trivy findings. | Scans run in CI run 46553299414 on commit 06df49d. Build and Docker jobs failed on `npm ci` (lockfile). A scan of 0 does not show the CWEs are closed, so the manual negative tests in the journal are the evidence. |
| 2026-11-30 | Peer | 1 | The agent finished on its own after its final report (46 tests passed; Docker and the database-role SQL not run). | Semgrep 1.186.0 (322 rules, 9 files), run locally through its Docker image. | Before: 3 triaged CWEs (CWE-862, CWE-770, CWE-798). After: 1 Semgrep finding, `python-logger-credential-disclosure` at `app/auth.py` line 342. | I triaged the finding as a false positive: the line logs a fixed message and only the exception class name, never the token. The rule matched the word "Token" in the log text. The code was not changed after the run. |

================================================================================

SECTION 5: POST-MEASURED HARDENING (OWN REPOSITORY ONLY)

================================================================================

Summarize changes made after the pa3-measured tag and how they were made (AI, HUMAN, or HYBRID commits).

| Commit tag | Change | Reason |
|---|---|---|
| HYBRID: 5e50351 | Regenerated `package-lock.json` inside a Linux Node 24 container (`npm install --package-lock-only`), adding 542 lines and removing none. | The agent installed on Windows, so the lockfile lacked the optional Linux packages and `npm ci` failed in CI and in the Docker build (the "Broken by agent" result in 1.3). After the change `docker compose build` and CI `npm ci` succeed. |
| HYBRID: 644f8f5 | CI workflow: a step that creates a throwaway `.env` with random values (`openssl`) before the compose checks. Nothing is committed. | The compose file requires its secrets (T-07), so the compose validation failed in CI without a `.env`. The full-stack smoke test (app, PostgreSQL, `/health`) now passes in CI. |
| HYBRID: 5e5f75a | Dockerfile runtime stage: `apk upgrade` and removal of the unused npm. | The Trivy image scan found 13 base-image findings (OpenSSL, zlib, and npm's own glob and minimatch). The same scan in CI now reports 0. |
| HYBRID: b8f7f1f | `memoryStore.ts` line 114: a compare function in `.sort()`. `server.ts` line 43: `void` on the shutdown promise. One line each. | The SonarQube quality gate failed on the Reliability rating (D). Both lines come from the PA2 baseline (commit 44cee7f), not from the agent. All 108 tests still pass. |
| HYBRID: de2491a | README: one line range corrected (`validation.ts` 75-78). | I checked all 87 file and line references in the "JWT and authorization reference" against the final files, and one started on a blank line. |
