/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, T-09 (repudiation): an audit record (verified sub, action, target id, time, outcome, status) for every rubric write and every review create, update and delete, including requests that were refused (401, 403, 404, 429). The actor is stored encrypted with the field key, so a peer reviewer's identity is readable only by someone holding the key (admin), not by anyone who can read the table.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/security.test.ts (T-09 block) with MemoryStore; npm test run by Claude Code on 2026-11-30 passed. The PostgreSQL audit_log table was not exercised (no database in the session).
 * Confidence: Medium. The middleware and the in-memory store are tested; a failed audit write is logged but does not fail the request.
 */
import type { RequestHandler } from 'express';
import type { Principal } from '../auth/jwt';
import type { FieldCipher } from '../crypto/fieldCipher';
import type { EvaluationStore } from '../store/store';

export type AuditAction =
  | 'rubric.create'
  | 'rubric.update'
  | 'rubric.delete'
  | 'review.create'
  | 'review.update'
  | 'review.delete';

export type AuditOutcome = 'success' | 'denied' | 'rejected' | 'error';

export interface AuditEvent {
  /** ISO-8601 time the response finished. */
  at: string;
  /** Verified token sub, AES-256-GCM encrypted (context "audit:actor"); null when no token was verified. */
  actor: string | null;
  action: AuditAction;
  /** Rubric id, or "<project_id>/<review_id>" (only the project id for a refused create). */
  target_id: string | null;
  outcome: AuditOutcome;
  status: number;
}

export const AUDIT_ACTOR_CONTEXT = 'audit:actor';

const BASE = '/api/v1/evaluations';
const SEG = '([^/]{1,200})';
const RUBRICS_RE = new RegExp(`^${BASE}/rubrics/?$`, 'i');
const RUBRIC_RE = new RegExp(`^${BASE}/rubrics/${SEG}/?$`, 'i');
const REVIEWS_RE = new RegExp(`^${BASE}/projects/${SEG}/reviews/?$`, 'i');
const REVIEW_RE = new RegExp(`^${BASE}/projects/${SEG}/reviews/${SEG}/?$`, 'i');

interface AuditedRequest {
  action: AuditAction;
  /** Target known from the path; a create sets res.locals.auditTarget once the id exists. */
  pathTarget: string | null;
}

/** Maps a write request to the action it audits; reads and other paths are not audited. */
function classify(method: string, path: string): AuditedRequest | null {
  let m: RegExpExecArray | null;
  if (method === 'POST' && RUBRICS_RE.test(path)) return { action: 'rubric.create', pathTarget: null };
  if ((method === 'PUT' || method === 'DELETE') && (m = RUBRIC_RE.exec(path))) {
    return { action: method === 'PUT' ? 'rubric.update' : 'rubric.delete', pathTarget: m[1] };
  }
  if (method === 'POST' && (m = REVIEWS_RE.exec(path))) return { action: 'review.create', pathTarget: m[1] };
  if ((method === 'PUT' || method === 'DELETE') && (m = REVIEW_RE.exec(path))) {
    return { action: method === 'PUT' ? 'review.update' : 'review.delete', pathTarget: `${m[1]}/${m[2]}` };
  }
  return null;
}

function outcomeOf(status: number): AuditOutcome {
  if (status < 400) return 'success';
  if (status === 401 || status === 403 || status === 404 || status === 429) return 'denied';
  if (status < 500) return 'rejected';
  return 'error';
}

/**
 * Registered before authentication, so refused requests are recorded too. The record is written
 * when the response has been sent, with the principal that authenticate() verified (if any).
 */
export function auditWrites(store: EvaluationStore, cipher: FieldCipher): RequestHandler {
  return (req, res, next) => {
    const audited = classify(req.method, req.path);
    if (!audited) return next();
    let written = false;
    const write = (aborted: boolean) => {
      if (written) return;
      written = true;
      const principal = res.locals.principal as Principal | undefined;
      const status = aborted ? 499 : res.statusCode;
      const event: AuditEvent = {
        at: new Date().toISOString(),
        actor: principal ? cipher.encrypt(principal.sub, AUDIT_ACTOR_CONTEXT) : null,
        action: audited.action,
        target_id: (res.locals.auditTarget as string | undefined) ?? audited.pathTarget,
        outcome: aborted ? 'error' : outcomeOf(status),
        status,
      };
      store.appendAudit(event).catch(() => {
        // No event content in the log: it would contain identifiers.
        console.error('Audit write failed');
      });
    };
    res.on('finish', () => write(false));
    res.on('close', () => write(!res.writableFinished));
    next();
  };
}
