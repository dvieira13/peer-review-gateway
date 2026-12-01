# PA3 CROSS-SERVICE REMEDIATION ANALYSIS (cross_service_remediation_analysis.md)

Student Name: Dylan Vieira
Assigned Domain Module: Domain 3: Peer Review & Evaluation Gateway
Core Technology Stack: Node.js 24 / TypeScript / Express 5 / PostgreSQL 17

Keep it concise. Use one results table per repository, then the analysis and limitations note.

================================================================================

AI DELIVERABLE METADATA BLOCK

================================================================================

Conceptual AI Contribution to this document: ~90%. Claude (claude.ai chat, Claude Sonnet 5.5) wrote the first draft from the results of my runs. I ran the tests, scans and CI jobs, and reviewed and reworded the text.
Summary of design-aid prompts: I asked Claude to turn my run results, manual tests and scan outputs into the template's tables and analysis. The results are mine; the first-draft wording is Claude's.
Chat share link(s) or appendix path in ./.ai_logs/: https://claude.ai/share/5cf09fd2-4fdb-4649-999a-a7676f35bd22; Claude Code transcripts in ./.ai_logs/

================================================================================

SECTION 1: REPOSITORIES

================================================================================

| Field | Own repository | Peer repository |
|---|---|---|
| Repository URL (peer: your fork or copy) | https://github.com/dvieira13/peer-review-gateway | https://github.com/dvieira13/cs763-project-assignment (branch `pa3-peer`) |
| Peer name (owner of original repo) | n/a | Stephanie Wang (`sw-stephaniewang/cs763-project-assignment`) |
| Domain module | Domain 3: Peer Review & Evaluation Gateway | Domain 4: Research Blog & Project Discussion Board |
| Stack | Node.js 24 / TypeScript / Express 5 / PostgreSQL 17 | Python / FastAPI / SQLAlchemy / PostgreSQL 16 |
| Starting tag | `assignment-2` (baseline commit `44cee7f`) | `Assignment-2` (commit `bb0007e`) plus two facilitator Docker files (commit `c285953`) |
| pa3-measured tag | `06df49d` | `7433de7` (the tag inherited from the original repo was replaced in my fork) |
| Iterations used (max 2) | 1 | 1 |
| Builds in Docker at pa3-measured | No, broken by agent (`npm ci` rejected the lockfile the agent made on Windows) | Yes (the image builds; I did not start the full stack, because the least-privilege database role was never created) |
| Scan tool(s) used | Semgrep, SonarQube, Trivy (SonarQube ran only after the build was repaired) | Semgrep |

================================================================================

SECTION 2: RESULTS TABLE, OWN REPOSITORY

================================================================================

List every CWE from your sast-triage-report.md and your 3 STRIDE threats. Add rows as needed.

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| CWE-306: missing authentication | Iteration 1. My test: 17 mock-issuer tokens; all 14 bad ones got 401 (including `alg: none`, HS256 key confusion, expired, wrong `iss`, wrong `aud`). No token: 401. A body with `reviewer_id`: 400. | None found | pa3-measured |
| CWE-639: no ownership check (BOLA) | Iteration 1. My test: another user's valid token tried to read, update and delete a review; 404 each time, same body as a missing review; review unchanged. | None found | pa3-measured |
| CWE-204: observable response discrepancy | Iteration 1, per the agent's tests. I checked the uniform 404 and the forged-reviewer rejection, but did not re-test the old duplicate-review and membership responses by hand. | None found | pa3-measured |
| CWE-1284: improper validation of a quantity | Iteration 1. My test: a weight of `1e308` gets 400. | None found | pa3-measured |
| T1 (T-09): Repudiation, P4 Store | Iteration 1. `audit_log` has 7 rows (actor encrypted, action, target, outcome, status), including denied requests. | None found | pa3-measured |
| T2 (T-16): Denial of service, P1 HTTP and routing | Iteration 1. 450 concurrent requests from one user: 300 x 200 and 150 x 429. | None found | pa3-measured |
| T3 (T-07): Tampering / Information disclosure, D1 PostgreSQL (credential in compose file) | Iteration 1. Compose takes every credential from a git-ignored `.env`; a search of every commit found my real password and key nowhere. | None found by the scans | pa3-measured |
| Agent-caused build defect (not a CWE or threat) | Not resolved at pa3-measured. The agent's `package-lock.json` lacked the optional Linux packages, so `npm ci` and the Docker build failed. | Yes: broken build, recorded and not repaired in the measured run. Once it built, Trivy found 13 base-image problems (OpenSSL, zlib, npm's `glob` and `minimatch`); I did not check whether the baseline image had them too. | Later commits `5e50351` (lockfile) and `5e5f75a` (image); final tag `assignment-3` (the tag PA4 uses, not `pa3-measured`) |

================================================================================

SECTION 3: RESULTS TABLE, PEER REPOSITORY

================================================================================

List the CWEs you triaged from your own Semgrep run on the peer's PA2 tag (Semgrep is sufficient) and the threats you targeted through the service-context section. Do not use the peer's security-analysis.md. Add rows as needed. If you do the optional full peer remediation for extra credit, log it separately, not in this table.

Where the peer's weaknesses and threats came from (this breaks a template rule). The template says to find the peer's weaknesses by running Semgrep myself on her Assignment 2 code, and not to use her security-analysis.md. I did not follow that in the measured run. I ran Semgrep on her Assignment 2 code twice, with two different sets of rules, and it found nothing both times. Semgrep can't spot a missing permission check (CWE-862), and it didn't flag her hard-coded database password (CWE-798). A list from my own scan alone would have been empty, so I took the three weaknesses (CWE-862, CWE-770, CWE-798) from her sast-triage-report.md, and the three threats from the STRIDE table in her security-analysis.md. I put them in the service-context section (3.4.b).

For this repository I checked only the agent's tests (I re-ran them: 46 passed), the Docker build, and one Semgrep run after the agent finished. I did not attack the running service, so "resolved" below rests on the agent's report and tests.

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| CWE-862: missing authorization (post and comment update and delete) | Iteration 1, per the agent's report and tests | None found by Semgrep. The agent reported a behaviour change: posts created before the change have no `author_sub`, so only an admin can edit or delete them. | pa3-measured |
| CWE-770: no limits (comment list and text export) | Iteration 1, per the agent's report and tests (pagination and an export cap) | None found by Semgrep | pa3-measured |
| CWE-798: hard-coded credentials (`DEFAULT_DATABASE_URL`) | Iteration 1. The fallback was removed, so `DATABASE_URL` is required; compose credentials come from `.env`. | None found by Semgrep. The agent said the JWKS path in `.env.example` is a guess. | pa3-measured |
| Repudiation | Iteration 1, per the agent's report (audit rows with the verified actor, including denied requests) | None found | pa3-measured |
| Denial of service | Iteration 1, per the agent's report (per-IP rate limit, request timeout, pagination). The agent noted that the limits are in memory and per IP, the timeout cannot interrupt a running handler, and `slowapi` has had no release since 2024. | None found by Semgrep | pa3-measured |
| Tampering / Information disclosure at PostgreSQL | Partly. Credentials come from environment variables and the README describes a least-privilege role, but the role SQL was never run. | None found | pa3-measured |
| Semgrep finding on the final code | n/a. One finding, `python-logger-credential-disclosure` at `app/auth.py` line 342. I read the line: it logs a fixed message and the exception class name, never the token, so I triaged it as a false positive. | n/a | n/a |

================================================================================

SECTION 4: COMPARATIVE ANALYSIS

================================================================================

4.1 Effectiveness: Own vs. Peer

On my own service the agent closed all 4 CWEs and all 3 threats in one iteration, and I confirmed most of them with my own attacks: 17 tokens, a cross-user read, update and delete, a student creating a rubric, a `1e308` weight, `v1:` ciphertext in the database, and a rate limit that gave 300 then 429. On the peer service the agent reported all 3 CWEs and 3 threats done in one iteration, and its 46 tests passed when I re-ran them. I did not attack it, so I can only say the agent says it is fixed and Semgrep found nothing real.

Both look like 100% in one iteration, but my confidence is different. I know my own service and had a running stack and token issuer; for the peer I had tests, a Docker build and one scan. A clean scan only means that nothing the scanner knows was left. It cannot see a missing ownership check or an unbounded weight. The scans did find problems outside the CWE list: base-image findings and two SonarQube reliability issues on my service, and one false positive on the peer. The one thing the agent left unresolved was my own build.

4.2 Agent Behavior

On both services the agent followed the working rules. It wrote tests first (my service: 81 of 108 failed before the changes; peer: 35 failed and 11 passed). It changed nothing outside the service folder or under `.github/`, did not commit or push, and used maintained libraries (`jose`, PyJWT, `express-rate-limit`, `slowapi`) instead of its own JWT code. Its final reports were honest about what it had not verified: no Docker run, the database-role SQL never run, the JWKS path in `.env.example` a guess, and `slowapi` possibly unmaintained.

The failures came from the environment, not the security logic. On my service the agent installed packages on Windows, so `package-lock.json` lacked the Linux optional packages and `npm ci` and Docker failed. It could not have seen this, because it cannot run Docker, and it had warned that Docker was untested. The peer build was not broken. I saw no ignored constraint or invented API, but I did not read all of the peer code, so I cannot rule that out there. The agent added a 128 KiB body limit to the peer service because none existed. The one peer scanner finding was a false positive.

4.3 Prompt Architecture Lessons

For the peer repository the service-context section had to carry everything specific to the service: the stack and test command, the endpoints (no health endpoint; `/docs` may stay public), the primary resource (the root post), the sensitive field (the moderation note, which did not exist, so the agent added it), the three roles and rules, the header to remove (`X-Moderator-Role`), and the weaknesses and threats. It also had to say that there is no type-check or build step, that I start the database, and that the Docker files came from the facilitator.

What I would change: (1) add a lockfile rule ("if you install a package, say which lockfile changed and that it must be regenerated on Linux"), because that was the one thing that broke; (2) ask the agent to name every environment variable and the JWKS path it assumed, so no guess hides in `.env.example`; (3) keep 3.1 and 3.2 stack-neutral (they were) and put every command and path in 3.4; (4) ask for a final list of everything it could not run, which the agent did well only because the prompt required it.

================================================================================

SECTION 5: LIMITATIONS NOTE ON PEER TRIAGE QUALITY

================================================================================

My confidence in the peer results is moderate for what I checked and low for the rest. I ran Semgrep twice on the peer's Assignment 2 tag (322 rules, then the security-audit, secrets, cwe-top-25 and python packs; Docker image 1.186.0): 0 findings both times. CI used 1144 rules (1.187.0) on my service, so the two scans differ. Semgrep covers known patterns only and cannot tell whether an ownership check is missing, so false negatives are likely for exactly the CWEs that matter here. I triaged the one finding by reading one line. I did not read the peer code line by line, start the full stack, send a forged token or a cross-user request, or run the least-privilege role SQL. The 46 tests were written by the same agent that wrote the code, and Python, FastAPI and SQLAlchemy are not my stack, so I may miss framework-specific mistakes. I spent one agent session and about an hour of checks on this service, against several hours on my own. In total I spent about 14 hours on Assignment 3. The peer's three weaknesses and three threats came from her own reports, not from my Semgrep run (see Section 3).
