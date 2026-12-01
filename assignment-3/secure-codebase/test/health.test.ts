/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file tests GET /health and the JSON 404 for unknown routes. PA3: /health stays public (no token), and unknown routes are only answered with 404 after authentication.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author.
 * Verification: run by Claude Code with npm test on 2026-11-30; all tests pass.
 * Confidence: Medium. The tests pass, but the author has not reviewed the PA3 changes.
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { authHeader, FAC1, makeApp } from './helpers';

describe('GET /health', () => {
  it('returns 200 with a small JSON body and needs no token', async () => {
    const res = await request(makeApp().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns a JSON 404 for unknown routes to an authenticated caller', async () => {
    const res = await request(makeApp().app).get('/api/v1/nope').set(await authHeader(FAC1));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });

  it('requires a token before answering for unknown routes', async () => {
    expect((await request(makeApp().app).get('/api/v1/nope')).status).toBe(401);
  });
});
