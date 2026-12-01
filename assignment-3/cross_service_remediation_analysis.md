# PA3 CROSS-SERVICE REMEDIATION ANALYSIS (cross_service_remediation_analysis.md)

Student Name: Dylan Vieira
Assigned Domain Module: Domain 3: Peer Review & Evaluation Gateway
Core Technology Stack: Node.js 24 / TypeScript / Express 5 / PostgreSQL 17

Keep it concise. Use one results table per repository, then the analysis and limitations note.

================================================================================

AI DELIVERABLE METADATA BLOCK

================================================================================

Conceptual AI Contribution to this document: ~70%. Claude (claude.ai chat, Claude Sonnet 5.5) wrote the first draft from the facts and results of my runs; I ran the tests, scans and CI jobs myself, and reviewed and reworded the text. **[HUMAN REVIEW: set your own percentage; ~70% is my placeholder. Then delete this tag.]**
Summary of design-aid prompts: I asked Claude to turn the results of my two measured runs, my manual tests and the scan outputs into the template's tables and analysis. The results themselves come from my own runs; the first-draft wording is Claude's.
Chat share link(s) or appendix path in ./.ai_logs/: https://claude.ai/share/5cf09fd2-4fdb-4649-999a-a7676f35bd22 (after the final Update); Claude Code transcripts in ./.ai_logs/

================================================================================

SECTION 1: REPOSITORIES

================================================================================

| Field | Own repository | Peer repository |
|---|---|---|
| Repository URL (peer: your fork or copy) | https://github.com/dvieira13/peer-review-gateway | https://github.com/dvieira13/cs763-project-assignment (branch `pa3-peer`) |
| Peer name (owner of original repo) | n/a | Stephanie Wang (`sw-stephaniewang/cs763-project-assignment`) |
| Domain module | Domain 3: Peer Review & Evaluation Gateway | Domain 4: Research Blog & Project Discussion Board |
| Stack | Node.js 24 / TypeScript / Express 5 / PostgreSQL 17 | Python / FastAPI / SQLAlchemy / PostgreSQL 16 |
| Starting tag | `assignment-2` (baseline commit `44cee7f`) | `Assignment-2` (commit `bb0007e`) plus two facilitator-provided Docker files (commit `c285953`) |
| pa3-measured tag | `06df49d` | `7433de7` (the tag inherited from the original repo was replaced in my fork) |
| Iterations used (max 2) | 1 | 1 |
| Builds in Docker at pa3-measured | No, broken by agent (`npm ci` rejected the lockfile the agent produced on Windows) | Yes (the image builds; I did not start the full stack, because the least-privilege database role was never created) |
| Scan tool(s) used | Semgrep, SonarQube, Trivy (SonarQube could not run at the measured state; it ran after the build was repaired) | Semgrep |

================================================================================

SECTION 2: RESULTS TABLE, OWN REPOSITORY

================================================================================

List every CWE from your sast-triage-report.md and your 3 STRIDE threats. Add rows as needed.

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| CWE-306: missing authentication | Iteration 1. My live tests: 17 tokens from the mock issuer (14 bad ones got 401, including `alg: none`, HS256 key confusion, expired, wrong `iss` and `aud`), no token gets 401, a body with its own `reviewer_id` gets 400. | None found | pa3-measured |
| CWE-639: no ownership check (BOLA) | Iteration 1. My live test: another user's valid token tried to read, update and delete a review and got 404 each time, with the same body as for a missing review; the review was unchanged. | None found | pa3-measured |
| CWE-204: observable response discrepancy | Iteration 1, according to the agent's tests. My own checks covered the uniform 404 and the rejection of a forged reviewer; I did not separately re-test the old duplicate-review and membership responses by hand. | None found | pa3-measured |
| CWE-1284: improper validation of a quantity | Iteration 1. My live test: a weight of `1e308` gets 400. | None found | pa3-measured |
| T1 (T-09): Repudiation, P4 Store | Iteration 1. The `audit_log` table has 7 rows with the actor (encrypted), action, target, outcome and status, including denied requests. | None found | pa3-measured |
| T2 (T-16): Denial of service, P1 HTTP and routing | Iteration 1. 450 concurrent requests from one user gave 300 x 200 and 150 x 429. | None found | pa3-measured |
| T3 (T-07): Tampering / Information disclosure, D1 PostgreSQL (credential in compose file) | Iteration 1. Compose takes every credential from a git-ignored `.env`; my search found my real password and key in no commit. | None found by the scans. | pa3-measured |
| Agent-caused build defect (not a CWE or threat) | Not resolved at pa3-measured. The agent's `package-lock.json` lacked the optional Linux packages, so `npm ci` and the Docker build failed. | Yes: broken build, recorded and not repaired in the measured run. Once the build worked, the Trivy image scan found 13 findings in the base image (OpenSSL, zlib, npm's own `glob` and `minimatch`); I did not check whether the baseline image had them too. | Later commits `5e50351` (lockfile) and `5e5f75a` (image), after the tag; final tag `assignment-3` on the last commit, made after the documents were finished (the PA4 secure variant is this tag, not `pa3-measured`) |

================================================================================

SECTION 3: RESULTS TABLE, PEER REPOSITORY

================================================================================

List the CWEs you triaged from your own Semgrep run on the peer's PA2 tag (Semgrep is sufficient) and the threats you targeted through the service-context section. Do not use the peer's security-analysis.md. Add rows as needed. If you do the optional full peer remediation for extra credit, log it separately, not in this table.

**Source of the peer's weaknesses and threats (a deviation from the template).** The template says to take the peer's CWEs from my own Semgrep run on her Assignment 2 tag and not to use her `security-analysis.md`. I did not follow that rule in the measured run. I ran Semgrep on her Assignment 2 tag twice (`p/default`, `p/python`, `p/owasp-top-ten`; then `p/security-audit`, `p/secrets`, `p/cwe-top-25`, `p/python`; Docker image, 6 Python files) and got 0 findings both times, so a list built only from my own scan would have been empty (Semgrep cannot detect missing authorization, CWE-862, and its secrets rules did not flag the default database URL, CWE-798). I therefore took the three weaknesses, CWE-862, CWE-770 and CWE-798, from her `sast-triage-report.md` (lines 42, 52 and 62) and the three STRIDE threats from the matrix in her `security-analysis.md` (section 6), and put them in the service-context section (3.4.b). The measured run is tagged and was not repeated, so I cannot change the results below; I report this so that they are read with it in mind. **[HUMAN REVIEW: state your real reason for using her reports, and decide whether to say this in the Blackboard submission comment too. Then delete this tag.]** One label note: her matrix lists the privileged shared database account under Elevation of privilege; my prompt lists it as Tampering and information disclosure at PostgreSQL, whose cells for that flow also mention write privileges and private rows.

For this repository I checked only the agent's tests (I re-ran them: 46 passed), the Docker build, and one Semgrep run after the agent finished. I did not attack the running service. "Resolved" below therefore rests on the agent's report and tests.

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| CWE-862: missing authorization (post and comment update and delete) | Iteration 1, according to the agent's report and tests | None found by Semgrep. Behaviour change reported by the agent: posts created before the change have no `author_sub`, so only an admin can edit or delete them. | pa3-measured |
| CWE-770: no limits (comment list and text export) | Iteration 1, according to the agent's report and tests (pagination and an export cap) | None found by Semgrep | pa3-measured |
| CWE-798: hard-coded credentials (`DEFAULT_DATABASE_URL`) | Iteration 1. The fallback was removed, so `DATABASE_URL` is required; the credentials in the compose files come from `.env`. | None found by Semgrep. The agent said the JWKS path in `.env.example` is a guess. | pa3-measured |
| Repudiation | Iteration 1, according to the agent's report (audit rows with the verified actor, including denied requests) | None found | pa3-measured |
| Denial of service | Iteration 1, according to the agent's report (per-IP rate limit, request timeout, pagination). The agent noted that the limits are in memory and per IP address, that the timeout cannot interrupt a handler already running, and that `slowapi` has had no release since 2024. | None found by Semgrep | pa3-measured |
| Tampering / Information disclosure at PostgreSQL | Partly. Credentials come from environment variables, and the README describes a least-privilege role, but the role SQL was never run. | None found | pa3-measured |
| Semgrep finding on the final code | n/a. One finding, `python-logger-credential-disclosure` at `app/auth.py` line 342. I read the line: it logs a fixed message and the exception class name, never the token, so I triaged it as a false positive. | n/a | n/a |

================================================================================

SECTION 4: COMPARATIVE ANALYSIS

================================================================================

4.1 Effectiveness: Own vs. Peer

On my own service, the agent closed all 4 CWEs and all 3 threats in one iteration, and I could show it for most of them with my own attacks: the mock issuer's 17 tokens, a cross-user read, update and delete, a student creating a rubric, a weight of `1e308`, a raw database check showing the comments stored as `v1:` ciphertext, and a rate limit that gave 300 and then 429. On the peer service the agent also reported all 3 CWEs and 3 threats as done in one iteration, and its 46 tests passed when I re-ran them, but I did not attack that service, so I can only say the agent says it is fixed and that Semgrep found nothing real.

The resolution rate looks the same, 100% in one iteration, but the confidence is different. The difference comes from what I could check. I know my own service and had a running stack with a token issuer; for the peer I had the tests, the Docker build and one scan. The kinds of issues also differ. The scans were clean on both, yet a scan cannot see a missing ownership check or an unbounded weight, so the clean scan only means that nothing the scanner knows about was left. The issues that the scans did find were not in the CWE list: the base-image findings and the two SonarQube reliability issues on my own service, and one false positive on the peer. The one thing the agent left unresolved was the build of my own service.

4.2 Agent Behavior

On both services the agent followed the working rules: it wrote or updated tests first (on my service 81 of 108 failed before the changes; on the peer 35 failed and 11 passed before the changes), changed nothing outside the service folder, touched nothing under `.github/`, and did not commit or push. It used maintained libraries (`jose`, PyJWT, `express-rate-limit`, `slowapi`) and did not write its own JWT code. Its final reports were honest about what it had not verified: it said that it could not run Docker, that the database-role SQL was never run, that the JWKS path in `.env.example` was a guess, and that `slowapi` may be unmaintained.

The failures were mostly in the environment, not in the security logic. On my own service the agent installed packages on Windows, which wrote a `package-lock.json` without the Linux optional packages, so `npm ci` and the Docker build failed; the agent could not have seen that, because it cannot run Docker, and it had warned that Docker was untested. It did not break the peer build. I did not see the agent ignore a constraint or invent a framework API, but I did not read all of the peer code, so I cannot rule that out there. It added a 128 KiB body limit to the peer service because it found no existing limit, which my prompt had said to keep. The one scanner finding on the peer code was a false positive.

4.3 Prompt Architecture Lessons

For the peer repository the service-context section had to carry nearly everything that was specific to the service: the stack and the exact test command, the endpoints (including that there is no health endpoint and that `/docs` may stay public), the primary resource (the root post), the designated sensitive field (the moderation note, which did not exist, so the agent had to add it), the three roles, the role rules, the header to remove (`X-Moderator-Role`), and the weaknesses and threats. It also had to say that there is no type-check or build step, that I start the database before the session, and that Docker files came from the facilitator.

What I would change so that it transfers better: (1) add a rule for lockfiles and build files, such as "if you install a package, tell me which lockfile changed and that it must be regenerated on Linux", because this was the one thing that broke; (2) ask the agent to name the exact environment variables and the JWKS path it assumed, so that no guess is hidden in `.env.example`; (3) keep the constraints in 3.1 and 3.2 stack-neutral (they already were) and move every command and path into 3.4; and (4) ask for a final list of everything it could not run, which the agent did well here but only because the prompt required it.

================================================================================

SECTION 5: LIMITATIONS NOTE ON PEER TRIAGE QUALITY

================================================================================

My confidence in the peer results is moderate for what I checked and low for what I did not. I ran Semgrep twice on the peer's Assignment 2 tag, with 322 rules and then with the security-audit, secrets, cwe-top-25 and python packs (Docker image, version 1.186.0; 0 findings both times), and not the 1144 rules that CI used on my own service (1.187.0), so the two scans are not the same. Semgrep covers known patterns only: it cannot tell whether an ownership check is missing, so false negatives are likely for exactly the CWEs that matter here. I triaged the single finding by reading one line, not by reading the whole file. I did not read the peer code line by line, I did not start the full stack, I did not send a forged token or a cross-user request to it, and I did not run the least-privilege role SQL. The 46 tests were written by the same agent that wrote the code. The domain and stack (Python, FastAPI, SQLAlchemy) are not mine, so I may also miss framework-specific mistakes. I spent one agent session and about an hour of checks on this service, against several hours on my own. In total I spent about 6 hours on Assignment 3. **[HUMAN REVIEW: enter your real total hours; 6 is my placeholder. Then delete this tag.]** The peer's three weaknesses and three threats came from her own reports, not from my Semgrep run (see Section 3).
