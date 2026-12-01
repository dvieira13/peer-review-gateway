<!--
Tool: Claude Code (claude-opus-5-5), 2026-11-30
Prompt Summary: PA3 secure-by-design prompt, section 3.3 item 5: service README with the "JWT and authorization reference" (file paths and line ranges for verification, allowlist, claims, authorization, encryption and each CWE fix), the 403/404 rule, key generation, configuration, the least-privilege database role (T-07), audit (T-09) and request budget (T-16).
AI Contribution: 100%
Human Modifications: None. Not yet reviewed by the author. 2026-11-30: corrected one line range (validation.ts 75-78); checked all 87 references against the files.
Verification: line ranges checked by Claude Code against the final source files on 2026-11-30 (grep with line numbers after the last code change); commands quoted here were run as listed in the final report; the SQL for the database role was NOT run.
Confidence: Medium. The code references were checked; the Docker and PostgreSQL instructions were not executed in the session.
-->
# Peer Review & Evaluation Gateway (Domain 3)

Node.js 24, TypeScript, Express 5, PostgreSQL 17. API base: `/api/v1/evaluations`. `GET /health` is public; every other endpoint needs `Authorization: Bearer <JWT>`.

## Running locally

```sh
npm ci
npm run typecheck
npm test            # Vitest + Supertest, in-memory store, locally generated RS256/ES256 keys, no network
npm run build
```

With Docker Compose: copy `.env.example` to `.env`, replace every `CHANGE_ME`, then `docker compose up --build`. Compose refuses to start if a required variable is missing, and `.env` is ignored by git (`.gitignore`) and by the Docker build context (`.dockerignore`).

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string (use the least-privilege role below) |
| `JWT_JWK_SET_URI` | yes | URL of the issuer's JSON Web Key Set |
| `JWT_ISSUER` | yes | Exact expected `iss` |
| `JWT_AUDIENCE` | yes | Value that `aud` must contain |
| `FIELD_ENCRYPTION_KEY` | yes | base64 of exactly 32 random bytes (AES-256-GCM key) |
| `DB_INIT_SCHEMA` | no (default `true`) | `false` skips `CREATE TABLE` at startup (needed for the least-privilege role) |
| `PORT` | no (default `3000`) | HTTP port |

The service refuses to start if any required variable is missing or empty, or if the key does not decode to 32 bytes. There are no defaults in code for the JWT settings. For local development the mock token issuer uses these documented example values (also in `.env.example`):

```
JWT_ISSUER=http://localhost:9000
JWT_AUDIENCE=cs763-api
JWT_JWK_SET_URI=http://host.docker.internal:9000/.well-known/jwks.json   # adjust to the mock issuer's JWKS path
```

### Generating the field encryption key

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
# or
openssl rand -base64 32
```

Put the output in `.env` as `FIELD_ENCRYPTION_KEY`. Never commit it. Losing the key makes stored comments and feedback unreadable; changing it requires re-encrypting existing rows (the `v1:` prefix leaves room for a new format version).

## Tokens, roles and access rules

The caller's identity is the verified `sub` claim and the roles are the `roles` claim (a JSON array of strings). Known roles are `admin`, `faculty_instructor` and `student_peer`; any other role string grants nothing. Identity and role are never read from the body, the query string or other headers. A review body that still contains `reviewer_id` or `reviewer_role` is rejected with 400.

| Endpoint | Roles allowed (else 403) | Record-level rule (else 404) |
|---|---|---|
| `GET /rubrics`, `GET /rubrics/{id}` | all three | none |
| `POST/PUT/DELETE /rubrics[/{id}]` | `admin`, `faculty_instructor` | none |
| `POST /projects/{p}/reviews` | `faculty_instructor`, `student_peer` (exactly one of them) | project must exist; review type = token role; owner = token `sub` |
| `GET /projects/{p}/reviews` | all three | returns only the reviews the caller may read |
| `GET /projects/{p}/reviews/{r}` | all three | author, admin, or faculty who teaches the project's course or lab |
| `PUT/DELETE /projects/{p}/reviews/{r}` | all three | author or admin |
| `GET /projects/{p}/summary` | all three | admin, teaching faculty, or a `student_peer` who is a member of the project |
| `GET /reports?course_id|lab_id` | `admin`, `faculty_instructor` | admin, or faculty who teaches that course or lab |

Teaching and membership come only from `src/mock/courses.ts`, `src/mock/labs.ts` (`instructor_ids`) and `src/mock/projects.ts` (`member_ids`), never from token claims. CS501 and lab_cybersec are taught by fac_001; CS640 and lab_ai by fac_002; CS790 has no instructor (only admin can read its report).

The `reviewer_id` of a `student_peer` review is returned only to its author and to admin. A faculty review's `reviewer_id` is returned to anyone who may read the review.

Two policy choices were made where the prompt left room: a `student_peer` may read the summary of projects they are a member of (not of other projects), and teaching faculty may read but not change other reviewers' reviews.

### The 403/404 rule

One rule across the service:

- **401** `{"error":{"code":"unauthorized","message":"Authentication required"}}` with `WWW-Authenticate: Bearer` for a missing, malformed, expired or otherwise invalid token. The body is the same for every reason.
- **403** `{"error":{"code":"forbidden",...}}` only when none of the caller's roles may use the endpoint at all (for example a `student_peer` creating a rubric or reading a report, an `admin` submitting a review, or a token with no known role).
- **404** with exactly the body of a record that does not exist when the caller's role may use the endpoint but not this record: another user's review (read, update or delete), a project summary the caller may not read, a report for a course or lab the caller does not teach.
- **409** `{"error":{"code":"conflict","message":"The review cannot be accepted for this project"}}` for both a second review of the same project by the same reviewer and a `student_peer` reviewing a project they are a member of, so the response does not reveal which case applies.

Authentication always happens before authorization, and authorization before input validation.

## JWT and authorization reference

All paths are relative to this folder. Line ranges were checked against the final files.

### JWT verification (S1, S3, S4)

| What | Where |
|---|---|
| JWKS key source: cached key set, key chosen by `kid`, one re-fetch on an unknown `kid` (30 s cooldown), 5 s download timeout | `src/auth/jwt.ts` lines 58-70 |
| Only a public RSA/EC key of the type the algorithm requires; shared secrets and private keys refused | `src/auth/jwt.ts` lines 72-91 |
| Principal built only from `sub` and the `roles` array; unknown roles dropped | `src/auth/jwt.ts` lines 93-105 |
| Verifier: `jose.jwtVerify` with the allowlist, issuer, audience, 60 s skew and required claims; refuses empty issuer/audience/key source | `src/auth/jwt.ts` lines 109-134 |
| Middleware: strict `Bearer <three base64url segments>` header, generic 401 on any failure, principal stored in `res.locals` | `src/auth/jwt.ts` lines 136-160 |
| Authentication applied to every route except `/health`; app creation fails without issuer/audience | `src/app.ts` lines 29-57 (order: lines 43-48) |
| Configuration from the environment, no defaults, fail on missing values | `src/config.ts` lines 21-25 and 36-62; used in `src/server.ts` lines 16-30 |
| Remote key source wired in the running service | `src/server.ts` lines 22-30 |

### Algorithm allowlist (S2)

| What | Where |
|---|---|
| The single list `ALLOWED_ALGORITHMS = ['RS256', 'ES256']` | `src/auth/jwt.ts` lines 22-24 |
| Passed to jose (which rejects other `alg` values, including `none` and HS*, before resolving a key) | `src/auth/jwt.ts` line 126 |
| Checked again before a key is used, and the key type fixed per algorithm | `src/auth/jwt.ts` lines 115-122 and 72-76 |

### Claim checks (S3)

| Claim | Where |
|---|---|
| `exp` required, expired tokens rejected, `CLOCK_SKEW_SECONDS = 60` | `src/auth/jwt.ts` line 27 and lines 124-133 |
| `iss` must equal `JWT_ISSUER` exactly | `src/auth/jwt.ts` line 127 |
| `aud` must contain `JWT_AUDIENCE` | `src/auth/jwt.ts` line 128 |
| `sub` required, 1 to 256 characters; `roles` must be an array of strings | `src/auth/jwt.ts` line 130 and lines 96-105 |

### Authorization checks (S5, S6)

| What | Where |
|---|---|
| Endpoint-to-role table (deny by default) | `src/auth/authorize.ts` lines 19-38 |
| Role check middleware (403) | `src/auth/authorize.ts` lines 43-54; applied on every route in `src/routes/rubrics.ts` lines 36, 47, 63, 70, 84, `src/routes/projects.ts` lines 85, 105, 151, 176, 185, 206, `src/routes/reports.ts` line 35 |
| Review type from the token role | `src/auth/authorize.ts` lines 56-65; used in `src/routes/projects.ts` lines 107-109 |
| Teaching relationship (mock data only) | `src/auth/authorize.ts` lines 67-76; data in `src/mock/courses.ts` lines 18-25 and `src/mock/labs.ts` lines 17-20 |
| Record rules: read review, modify review, summary, reviewer_id visibility | `src/auth/authorize.ts` lines 78-103 |
| Summary record check (404) | `src/routes/projects.ts` lines 85-88 |
| Owner stored from the token `sub` on create | `src/routes/projects.ts` lines 124-137 |
| List returns only readable reviews | `src/routes/projects.ts` lines 160-161 |
| Single review read / update / delete record checks (404) | `src/routes/projects.ts` lines 176-183, 185-189, 206-215 |
| Store update/delete also match the authorized reviewer | `src/store/pgStore.ts` lines 321-345, `src/store/memoryStore.ts` lines 88-102 |
| Report scope check (404) | `src/routes/reports.ts` lines 50-60 |
| reviewer_id shown only to author and admin | `src/domain/presenters.ts` lines 29-33 |

### Field encryption and decryption (S7)

| What | Where |
|---|---|
| AES-256-GCM, random 96-bit nonce, `v1:<nonce>:<ciphertext>:<tag>` (base64url), record/field bound as AAD | `src/crypto/fieldCipher.ts` lines 11-62 |
| Encrypt comments and every feedback before storage / decrypt for a returned review | `src/crypto/reviewFields.ts` lines 12-38 |
| Encrypted on create and update | `src/routes/projects.ts` lines 139 and 202 |
| Decrypted only for reviews returned to an authorized caller | `src/routes/projects.ts` lines 172 and 182, `src/routes/reports.ts` line 82 |
| Key from `FIELD_ENCRYPTION_KEY`, exactly 32 bytes, value never echoed | `src/config.ts` lines 27-34 |

Scores and points stay in clear because the summary and the minimum-score filter use them. There is no search over comments.

### Fixes for the listed weaknesses

| Weakness | Fix | Where | Tests |
|---|---|---|---|
| CWE-306 missing authentication | Bearer JWT required on every route except `/health`; identity and role only from the token; `reviewer_id`/`reviewer_role` removed from bodies and rejected | `src/app.ts` lines 42-48; `src/auth/jwt.ts` lines 109-160; `src/domain/validation.ts` lines 41-46, 214-225, 232-246; `src/routes/projects.ts` lines 105-136 | `test/auth.test.ts`, `test/reviews.test.ts` ("rejects identity or role sent in the body") |
| CWE-639 no ownership check | Every single-review read, update and delete compares the caller with the stored review (404 when refused); the store's UPDATE/DELETE also require the same `reviewer_id` | `src/auth/authorize.ts` lines 78-88; `src/routes/projects.ts` lines 176-215; `src/store/pgStore.ts` lines 321-345 | `test/authorization.test.ts` |
| CWE-204 observable response discrepancy | Reviewer derived from the token (the "unknown reviewer_id" and "role does not match" cases no longer exist); duplicate and own-project reviews get one identical 409; the unique-constraint error maps to the same body; not-found messages no longer echo ids | `src/errors.ts` lines 37-41, 52-57, 93-96; `src/routes/projects.ts` lines 121-122, 138-143 | `test/reviews.test.ts` ("same response (CWE-204)"), `test/authorization.test.ts` |
| CWE-1284 unbounded quantities | `weight` and `max_points` in (0, 1000], `points` in [0, 1000], at most 500 criteria and scores; the score must be finite and in 0..100 before saving; error log reduced to error class and code | `src/domain/validation.ts` lines 17-20, 75-78, 150-155, 199; `src/domain/scoring.ts` lines 22-36; `src/errors.ts` lines 70-80 | `test/security.test.ts` ("CWE-1284" and "S9" blocks), `test/rubrics.test.ts` |

### Threat mitigations

| Threat | Mitigation | Where | Tests |
|---|---|---|---|
| T-09 repudiation | Append-only audit record (encrypted verified `sub`, action, target id, time, outcome, status) for rubric writes and review create/update/delete, including 401/403/404/429 refusals | `src/audit/audit.ts` lines 24-103; registered in `src/app.ts` line 44; `audit_log` table in `src/store/pgStore.ts` lines 58-68, insert at lines 347-352 | `test/security.test.ts` ("T-09") |
| T-16 denial of service | Per-address limit before authentication (600/min), per-caller limit after it (300/min), 10 s request timeout (503), HTTP server timeouts, PostgreSQL pool/statement timeouts, existing 100kb body limit, JWKS re-fetch cooldown | `src/http/limits.ts` lines 14-69; `src/app.ts` lines 43-48; `src/server.ts` lines 35-38; `src/store/pgStore.ts` lines 129-141 | `test/security.test.ts` ("T-16", "keeps the 100kb request size limit"), `test/auth.test.ts` ("does not re-fetch on every unknown kid") |
| T-07 database credential in compose | Credentials and keys only in the git-ignored `.env`; Compose uses `${VAR:?}` placeholders; least-privilege role below | `docker-compose.yml`, `.env.example`, `.gitignore`, `.dockerignore` | not testable in Vitest (Docker not run) |

The audit `actor` is encrypted with the field key (context `audit:actor`), so a peer reviewer's identity in the audit log is readable only by someone holding the key (an administrator), not by anyone who can read the table. Reads are not audited.

## Database credentials and least-privilege role (T-07)

No credential is committed: `docker-compose.yml` only references variables from `.env`. In any shared or production environment the application should not connect as the database owner. Suggested setup (run once as the owner after the schema exists; **not executed in the PA3 session**):

```sql
CREATE ROLE prg_app LOGIN PASSWORD '<from your secret store>';
REVOKE ALL ON DATABASE prg FROM PUBLIC;
GRANT CONNECT ON DATABASE prg TO prg_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO prg_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rubrics, project_rubric_bindings, reviews TO prg_app;
-- Audit log is append-only for the application: no SELECT, UPDATE or DELETE.
GRANT INSERT ON audit_log TO prg_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO prg_app;
```

Then set `DATABASE_URL=postgres://prg_app:<password>@db:5432/prg` and `DB_INIT_SCHEMA=false` in `.env`, so the service no longer issues `CREATE TABLE` and needs no DDL rights. The role has no superuser, no `CREATEDB`/`CREATEROLE`, cannot alter the schema, and cannot read or rewrite the audit log.

## Logging

Error logs contain only the error class and a database error code. They never contain request bodies, row data (the PostgreSQL `detail` field), identities, tokens, keys or decrypted comments. Authentication failures are not logged with a reason.
