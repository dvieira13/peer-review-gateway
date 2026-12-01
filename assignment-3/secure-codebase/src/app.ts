/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file is the Express app factory, which takes an injected EvaluationStore so tests can use the in-memory store. PA3 (CWE-306, S1, S7, T-09, T-16): the factory also takes the JWT key source, issuer and audience (so tests inject a local JWKS) and the field cipher, and registers request timeout, write auditing, per-address rate limiting, authentication, per-caller rate limiting and body parsing in front of every route except /health.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck, npm test and build run by Claude Code on 2026-11-30 passed; every integration test builds the app through this factory.
 * Confidence: Medium-high. The middleware order is covered by tests (401 before 404, /health public, audit of 401s, rate limits); not run in Docker in this session.
 */
import express, { type Express } from 'express';
import { auditWrites } from './audit/audit';
import { authenticate, type AuthConfig } from './auth/jwt';
import type { FieldCipher } from './crypto/fieldCipher';
import { errorHandler, notFoundHandler } from './errors';
import { DEFAULT_LIMITS, ipRateLimit, requestTimeout, userRateLimit, type RequestLimits } from './http/limits';
import { projectsRouter } from './routes/projects';
import { reportsRouter } from './routes/reports';
import { rubricsRouter } from './routes/rubrics';
import type { EvaluationStore } from './store/store';

export interface AppDeps {
  store: EvaluationStore;
  /** S1: where verification keys come from (remote JWKS in server.ts, a local JWKS in tests). */
  auth: AuthConfig;
  /** S7: encrypts review comments and feedback before they reach the store. */
  fieldCipher: FieldCipher;
  limits?: Partial<RequestLimits>;
}

export function createApp({ store, auth, fieldCipher, limits }: AppDeps): Express {
  const budget: RequestLimits = { ...DEFAULT_LIMITS, ...limits };
  // Built first so a missing issuer, audience or key source stops the app from being created (S3).
  const requireToken = authenticate(auth);

  const app = express();
  app.disable('x-powered-by');

  // Docker health check; deliberately does not touch the database (decision 3). Public (no token).
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // Everything below needs a verified token: authenticate first, then authorize per route.
  app.use(requestTimeout(budget));
  app.use(auditWrites(store, fieldCipher));
  app.use(ipRateLimit(budget));
  app.use(requireToken);
  app.use(userRateLimit(budget));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api/v1/evaluations/rubrics', rubricsRouter(store));
  app.use('/api/v1/evaluations/projects', projectsRouter(store, fieldCipher));
  app.use('/api/v1/evaluations/reports', reportsRouter(store, fieldCipher));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
