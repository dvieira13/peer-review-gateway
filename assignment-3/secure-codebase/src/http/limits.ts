/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, T-16 (denial of service): a request budget in addition to the existing 100kb body limit. Per-address rate limiting before authentication (also bounds JWKS re-fetch attempts), per-caller (token sub) rate limiting after authentication, both with the maintained express-rate-limit package, and a per-request timeout that answers 503.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/security.test.ts (T-16 block); npm test run by Claude Code on 2026-11-30 passed. The default numbers were not load-tested.
 * Confidence: Medium. The limiter is in-memory per process, so it does not share counts across replicas, and behind a reverse proxy "trust proxy" must be configured for per-address limits to work.
 */
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { principalOf } from '../auth/jwt';
import { requestTimedOut, tooManyRequests } from '../errors';

export interface RequestLimits {
  /** Rate-limit window in milliseconds. */
  windowMs: number;
  /** Requests per window per client address, counted before authentication. */
  perIp: number;
  /** Requests per window per authenticated caller (token sub). */
  perUser: number;
  /** Time after which a request is answered with 503. */
  requestTimeoutMs: number;
}

export const DEFAULT_LIMITS: RequestLimits = {
  windowMs: 60_000,
  perIp: 600,
  perUser: 300,
  requestTimeoutMs: 10_000,
};

export function ipRateLimit(limits: RequestLimits): RequestHandler {
  return rateLimit({
    windowMs: limits.windowMs,
    limit: limits.perIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(tooManyRequests()),
  });
}

export function userRateLimit(limits: RequestLimits): RequestHandler {
  return rateLimit({
    windowMs: limits.windowMs,
    limit: limits.perUser,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Runs after authenticate(), so the key is the verified sub, never a client-supplied value.
    keyGenerator: (_req, res) => `sub:${principalOf(res).sub}`,
    handler: (_req, _res, next) => next(tooManyRequests()),
  });
}

/** Answers 503 if the handler has not responded in time; a late response is then discarded. */
export function requestTimeout(limits: RequestLimits): RequestHandler {
  return (_req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        const err = requestTimedOut();
        res.status(err.status).json({ error: { code: err.code, message: err.message } });
      }
    }, limits.requestTimeoutMs);
    timer.unref();
    const clear = () => clearTimeout(timer);
    res.on('finish', clear);
    res.on('close', clear);
    next();
  };
}
