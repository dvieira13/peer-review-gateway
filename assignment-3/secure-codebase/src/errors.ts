/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file defines HTTP error types and the JSON error handler. PA3: generic 401/403/429/503 errors, one uniform response for every refused review submission (CWE-204), and an error log that records only the error class and code, never the message, row data, identities, keys or tokens (CWE-1284, S9).
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: typecheck and npm test run by Claude Code on 2026-11-30 passed; the log content is asserted in test/security.test.ts (S9 block) and the uniform bodies in test/auth.test.ts, test/authorization.test.ts and test/reviews.test.ts.
 * Confidence: Medium-high. Small and covered by tests; the author has not reviewed the PA3 changes.
 */
import type { ErrorRequestHandler, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: string[],
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, details?: string[]) =>
  new HttpError(400, 'bad_request', message, details);
export const notFound = (message: string) => new HttpError(404, 'not_found', message);
export const conflict = (message: string, details?: string[]) =>
  new HttpError(409, 'conflict', message, details);
export const unprocessable = (message: string, details?: string[]) =>
  new HttpError(422, 'unprocessable_entity', message, details);

/** S1: one body for every authentication failure; the reason is never disclosed. */
export const unauthorized = () => new HttpError(401, 'unauthorized', 'Authentication required');
/** S6: only for a role that cannot use the endpoint at all. */
export const forbidden = () => new HttpError(403, 'forbidden', 'This operation is not allowed for the caller\'s role');
export const tooManyRequests = () => new HttpError(429, 'too_many_requests', 'Too many requests');
export const requestTimedOut = () => new HttpError(503, 'timeout', 'The request took too long');
/**
 * CWE-204: a duplicate review and a review of the caller's own project get the same answer,
 * so the response does not tell who reviewed what or who is a member of which project.
 */
export const reviewNotAccepted = () => new HttpError(409, 'conflict', 'The review cannot be accepted for this project');

/** Thrown by a store when a project is already bound to a rubric. */
export class ProjectAlreadyBoundError extends Error {
  constructor(public readonly projectIds: string[]) {
    super(`Project(s) already bound to a rubric: ${projectIds.join(', ')}`);
    this.name = 'ProjectAlreadyBoundError';
  }
}

/** Thrown by a store when the same reviewer reviews the same project twice. */
export class DuplicateReviewError extends Error {
  constructor() {
    super('Duplicate review');
    this.name = 'DuplicateReviewError';
  }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(notFound('Route not found'));
};

function sendError(res: Parameters<ErrorRequestHandler>[2], err: HttpError): void {
  if (err.status === 401) res.set('WWW-Authenticate', 'Bearer');
  res.status(err.status).json({
    error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
  });
}

/**
 * S9 / CWE-1284: only the error class and a database error code are logged. The message, the
 * pg "detail" (which contains the failing row), the stack, the request and the token are not.
 */
function logUnexpected(err: unknown): void {
  const name = err instanceof Error ? err.name : typeof err;
  const code = typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string'
    ? (err as { code: string }).code.slice(0, 16)
    : undefined;
  console.error('Unhandled error', code ? { name, code } : { name });
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // A response was already sent (for example by the request timeout); nothing more to do.
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    sendError(res, err);
    return;
  }
  if (err instanceof ProjectAlreadyBoundError) {
    res.status(409).json({ error: { code: 'conflict', message: err.message, details: err.projectIds } });
    return;
  }
  if (err instanceof DuplicateReviewError) {
    sendError(res, reviewNotAccepted());
    return;
  }
  // Malformed JSON body from express.json().
  if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'bad_request', message: 'Request body is not valid JSON' } });
    return;
  }
  if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body is too large' } });
    return;
  }
  logUnexpected(err);
  res.status(500).json({ error: { code: 'internal_error', message: 'Internal server error' } });
};
