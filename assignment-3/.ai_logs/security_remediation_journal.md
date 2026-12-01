# PHASE 3 SECURITY REMEDIATION & AI TELEMETRY LOG

* **Student Name :** Dylan Vieira  
* **Track A (Own Service):** Domain 3: Peer Review & Evaluation Gateway \| Node.js 24 / TypeScript / Express 5 / PostgreSQL 17  
* **Track B (Swapped Service):** Domain 4: Research Blog & Project Discussion Board (Stephanie Wang's service, my fork `dvieira13/cs763-project-assignment`, branch `pa3-peer`) \| Python / FastAPI / SQLAlchemy / PostgreSQL 16  
* **AI Tools / Models Used (if changed from Phase 2):** Claude Code 2.1.325 with `claude-opus-5-5` for both measured runs (Phase 2 used 2.1.317; it auto-updated, and auto-update is now off). Both saved transcripts confirm it: every version and model field matches (Track A 442 and 296, Track B 272 and 131). I also used Claude (claude.ai chat, Claude Sonnet 5.5) to design the prompt, write helper scripts and draft this log.  
* **Telemetry Log Files / Links:** Track A: `/.ai_logs/2026-11-30-win-b1d5952b.jsonl` \| Track B: `/.ai_logs/2026-11-30-win-9566f984.jsonl` (identical copies: `/.ai_logs/phase3_trackA.jsonl` and `/.ai_logs/phase3_trackB.jsonl`)  
* **Conceptual AI Contribution to this log:** ~90%. Claude (claude.ai chat, Claude Sonnet 5.5) wrote the first draft from the facts of my runs; I ran the tests, attacks and scans, and reviewed and reworded the text.  
* **Summary of design-aid prompts:** I asked Claude to draft the prompt, the helper scripts and this log from my run results, and to help read scan, test and CI output. The measured runs were Claude Code sessions.  
* **Chat share link:** https://claude.ai/share/5cf09fd2-4fdb-4649-999a-a7676f35bd22  

---

* ### 1\. Defensive Architecture & Crypto Verification (How the Fixes Work)

*Briefly explain how your AI agent implemented your new security controls (asymmetric JWT signature verification, row-level BOLA checks, and input sanitization/database locks). Confirm how you manually verified that no hardcoded keys or weak algorithms were left behind.*

> **How the runs worked.** Each service got the same prompt, with only the service-context section changed, in one session, with no manual code changes (`prompt-architecture.md`). I stopped after one iteration on both, because the scans reported nothing for the agent to act on. Track A is tagged `pa3-measured` at `06df49d`, Track B at `7433de7`. The descriptions below come from the agent's final reports and the README it wrote. I read `src/auth/jwt.ts`, `src/auth/authorize.ts`, `src/crypto/fieldCipher.ts`, `src/crypto/reviewFields.ts` and the route handlers in `src/routes/projects.ts` against this description, and I can explain them: how a token is verified (algorithm allowlist, `exp`, `iss`, `aud`, public keys only), how the role table and the per-record checks decide between 403 and 404, and how each review field is encrypted with AES-256-GCM. I did not read the rest of the regenerated code line by line. I also checked that every file path named here exists, checked the README line ranges by script (87 references), and tested my running service with valid and forged tokens, cross-user requests, rate-limit bursts and a database dump.
>
> **Track A: JWT verification (CWE-306).** `src/auth/jwt.ts` verifies every token with the `jose` library. Public keys come from a key set at `JWT_JWK_SET_URI`, chosen by `kid`, cached, with one re-fetch for an unknown `kid`. Only RS256 and ES256 are accepted, in one list (`ALLOWED_ALGORITHMS`, `src/auth/jwt.ts` lines 22-24, passed to `jose` at line 126). `alg: none`, HS256 and every other algorithm are refused, and a shared secret is never a key. The service requires `exp` (60 seconds of skew), `iss` equal to `JWT_ISSUER` and `aud` containing `JWT_AUDIENCE`. Any bad or missing token gets the same 401. `src/config.ts` has no defaults, so the service will not start without its settings. Identity is the `sub` claim and roles are the `roles` claim; a body that sends `reviewer_id` or `reviewer_role` is rejected.
>
> **Track A: row-level authorization (CWE-639, CWE-204).** `src/auth/authorize.ts` has the endpoint-to-role table (deny by default) and the per-record rules. A review can be read by its author, by a faculty instructor who teaches the project (static data in `src/mock/courses.ts` and `src/mock/labs.ts`), and by an admin. Someone who may not see a review gets a 404 with the same body as a missing review; a role that cannot use the endpoint at all gets 403. The store's update and delete also match on the reviewer. The reviewer now comes from the token, so the old 409 and 422 answers that revealed who had reviewed are gone.
>
> **Track A: validation (CWE-1284).** `src/domain/validation.ts` bounds weights, `max_points` and points (maximum 1000, at most 500 criteria), rejects unknown fields, and checks all six write endpoints. `src/domain/scoring.ts` refuses a result that is not finite. Error logs no longer contain row data or reviewer ids.
>
> **Track A: encryption of the sensitive field.** `src/crypto/fieldCipher.ts` uses AES-256-GCM with a new random nonce per value and stores `v1:<nonce>:<ciphertext>:<tag>`. `src/crypto/reviewFields.ts` encrypts review comments and per-criterion feedback before they are written, and decrypts them only for callers who may read the review. The key is `FIELD_ENCRYPTION_KEY` (base64, 32 bytes); the service will not start without it. Scores stay readable because the summary and filters use them.
>
> **Track A: my three threats.** T-09 (repudiation): `src/audit/audit.ts` writes the verified actor (encrypted), action, target, time, outcome and status to `audit_log`, including denied requests. T-16 (denial of service): `src/http/limits.ts` adds 600 requests per minute per IP, 300 per user, and a request timeout. T-07 (database credential): `docker-compose.yml` takes every credential from a git-ignored `.env` and stops if one is missing.
>
> **Track B (peer service), from the agent's final report.** `app/auth.py` checks tokens with PyJWT against a key set (RS256 and ES256 only, `exp`, `iss`, `aud`) and has a role table where anything not listed is refused. `app/crypto.py` encrypts the moderation note with AES-256-GCM. `app/main.py` adds owner checks (404 for records the caller may not see), pagination and an export cap. `app/database.py` no longer has the hard-coded `DATABASE_URL` default. `app/audit.py` writes audit rows and `app/middleware.py` adds a body limit and a timeout. I did not read the Track B code line by line; I read only the Semgrep finding at `app/auth.py` line 342 and the lines around it. The rest is the agent's description, checked by its 46 tests, the Docker build and Semgrep.
>
> **How I checked for hardcoded keys and weak algorithms (Track A, 2026-11-30).** Four searches: (1) `git grep` for `-----BEGIN ... PRIVATE KEY` in `secure-codebase`: no match. (2) `git grep` for `HS256`, `HS384`, `HS512` and `"none"` in `src`: two matches, both comments in `src/auth/jwt.ts`; the allowlist is `['RS256', 'ES256']`. (3) `git grep` for password, secret and API-key assignments with a string value in `src`, `docker-compose.yml` and `.env.example`: no match. (4) I took my real database password and encryption key from the git-ignored `.env` and searched every commit with `git grep -F`: neither is in any commit. The first commit still holds the old Assignment 2 database password; that was weakness T-07, not a leak of a current value. I also looked at the raw database (see Section 2).

---

### 2\. Manual Security Verification & Negative Testing Log

*\*Log the manual exploit re-tests (e.g., forged JWTs, cross-user BOLA attempts) and SAST re-scans you ran by hand to prove your Phase 2 CWEs are closed.\**

> **Reflection.** The agent wrote tests first. 81 of 108 failed before its changes and all 108 passed after. The same agent wrote those tests, so I attacked the running service myself to double-check it was all resolved. Semgrep and Trivy found 0 problems in the measured code, but my own attacks were the real evidence for CWE-639 and CWE-1284. The scans did find a couple things the tests missed - 13 base-image problems (Trivy) and 2 small reliability issues from my old baseline (SonarQube). The biggest failure was the build. The agent's lockfile broke `npm ci` on Linux, so I recorded "Broken by agent" and fixed it after the tag.
>
> When I attacked them, the agent got these right - the token checks, the 404 rule, the encrypted fields, the audit rows and the rate limits. The two mistakes I made were that my first rate-limit test was too slow and showed all 200s, and that I first took a Semgrep finding on the peer code for a real credential leak until I read the line. Next time I would tell the agent to run `npm ci` and the Docker build in a clean environment, and an image scan, before it reports done. On the peer service I only had tests and scans, so I trust that result less.

---

| Date | Target Endpoint / CWE | Negative Test / Re-Scan Method | Verified Outcome |
| :---- | :---- | :---- | :---- |
| 2026-11-30 | Whole service, Track A | Re-ran `typecheck`, the tests and the build after the agent stopped (the tests are the agent's). | Type check and build clean; 108 tests passed in 9 files. |
| 2026-11-30 | Docker build, Track A (measured state) | `docker compose config` and `docker compose build` with a `.env` copied from `.env.example`. | Config valid. Build FAILED: `npm ci` rejected the lockfile. Recorded as "Broken by agent". |
| 2026-11-30 | Track A, CI run 46553299414 on `06df49d` (`pa3-measured`) | Semgrep (1144 rules, 24 files) and Trivy filesystem scan in CI; Trivy re-run locally to confirm it read the lockfile and Dockerfile. | Semgrep 0, Trivy 0. Build, Docker and SonarQube jobs failed on `npm ci`. |
| 2026-11-30 | `GET /health`, `GET /rubrics` (CWE-306) | `curl` without a token. | `/health` 200 (public); `/rubrics` 401. |
| 2026-11-30 | JWT middleware (CWE-306), `GET /rubrics` | 17 tokens from the mock issuer's `negative` command: 14 to reject (`expired`, `not_yet_valid`, `missing_exp`, `wrong_issuer`, `wrong_audience`, `expired_2min`, `alg_none`, `hs256_key_confusion`, `bad_signature`, `tampered_payload`, `unknown_kid`, `alg_not_allowed`, `jku_injection`, `malformed`) and 3 to accept (`valid`, `valid_other_user`, `valid_aud_array`). | All 14 bad tokens got 401. The 3 good ones passed authentication and got 403, because the issuer's default role `user` is not one of my roles. 0 unexpected results. |
| 2026-11-30 | `GET/PUT/DELETE /projects/proj_102/reviews/{id}` (CWE-639) | `stu_001` created a review; `stu_002` (valid token, different user) tried to read, update and delete it. | 404, 404, 404, with the same body as for a missing review. `stu_001` still read the review with its comments unchanged. |
| 2026-11-30 | `POST /rubrics` (role check) | A `student_peer` token created a rubric. | 403. |
| 2026-11-30 | `POST /rubrics` (CWE-1284) | Weight of `1e308`. | 400. |
| 2026-11-30 | `POST /projects/{id}/reviews` (CWE-306 / CWE-204) | A body with `reviewer_id: adm_001` and `reviewer_role: admin`. | 400 (rejected). |
| 2026-11-30 | PostgreSQL (encryption at rest) | `pg_dump`, searched for the comment text `SECRET-COMMENT-FOR-DB-CHECK` and the feedback text. | Plaintext matches: 0 and 0. 8 lines contain `v1:` (7 audit actors plus the review row). |
| 2026-11-30 | Source and git history (keys, weak algorithms) | The four `git grep` searches in Section 1. | No private key; weak-algorithm names only in two comments; no hardcoded secret; my real password and key are in no commit. |
| 2026-11-30 | Rate limit (T-16) | 360 sequential `curl` requests with one token, then 450 concurrent requests (limit 300 per minute per user). | Sequential run: all 200 (too slow, it crossed the 60 s window). Concurrent run: 300 x 200 and 150 x 429. |
| 2026-11-30 | `audit_log` (T-09) | Read the table after the tests. | 7 rows (actor encrypted, action, target, time, outcome, status), including `denied` 404 for `stu_002`'s update and delete and `denied` 403 for the student's rubric attempt. |
| 2026-11-30 | Track A, hardening commit `5e50351` | Regenerated `package-lock.json` in a Linux Node container; `docker compose build`. | Build succeeded. |
| 2026-11-30 | Track A, CI run 46565935334 on `644f8f5` | Full CI after adding a throwaway `.env` step. | All 6 jobs passed, including the full-stack smoke test. Trivy image scan: 13 findings (OpenSSL, zlib, npm's `glob` and `minimatch`). |
| 2026-11-30 | Track A, CI run 46566837008 on `5e5f75a` | Trivy image scan after `apk upgrade` and removal of npm from the runtime stage. | All 6 jobs passed. Image findings 0; Semgrep 0; Trivy filesystem 0. |
| 2026-11-30 | Track A, SonarQube on `5e5f75a` | Read the project summary in the SonarQube web interface. | Quality gate failed on Reliability (D). Security A, Maintainability A, coverage 83.89%, duplications 0.0%. Two reliability issues, both from the baseline commit `44cee7f` (`src/store/memoryStore.ts` line 114, `src/server.ts` line 43). |
| 2026-11-30 | Track A, CI run 46567865920 on `b8f7f1f` | Fixed both lines; re-ran type check and tests; full CI. | 108 tests passed; all 6 CI jobs passed. SonarQube, latest analysis on `main` (about 22:25 local): quality gate Passed, 0 open issues, 0.0% duplication, 83.9% coverage. |
| 2026-11-30 | Track B, tests | Recreated the database with throwaway credentials and ran the agent's suite. | 46 passed (the 7 original tests plus 39 new ones). |
| 2026-11-30 | Track B, Docker build | `docker compose --env-file .env.example -f docker-compose.yml -f docker-compose.app.yml config` and `build`. | Config valid; image built. Full stack not started (the least-privilege database role was never created). |
| 2026-11-30 | Track B, Semgrep 1.186.0 (322 rules, 9 files) on `7433de7` (`pa3-measured`) | Ran through its Docker image. | 1 finding: `python-logger-credential-disclosure` at `app/auth.py` line 342. I read the line: it logs a fixed message and `type(error).__name__`, never the token. False positive; code not changed. |

&nbsp;
