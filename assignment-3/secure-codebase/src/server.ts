/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-16; PA3 changes by Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: Build the Domain 3 Peer Review & Evaluation Gateway from master-spec.md; this file is the service entry point, which connects to PostgreSQL via DATABASE_URL, creates the tables and listens on PORT (default 3000). PA3 (S1, S3, S7, T-07, T-16): loads and checks all security configuration before anything else and exits if it is missing, builds the remote JWKS key source and the field cipher, can skip schema creation for a least-privilege database role, sets HTTP server timeouts, and logs startup failures without secrets.
 * AI Contribution: 100%
 * Human Modifications: None. Baseline committed unedited (commit aedffac); PA3 changes not yet reviewed by the author. 2026-11-30: SonarQube reliability fix (one line).
 * Verification: typecheck and build run by Claude Code on 2026-11-30 and passed; not exercised by Vitest (needs a live database and issuer) and not started in this session, so check it with docker compose. loadConfig is covered by test/auth.test.ts.
 * Confidence: Medium. Compiles and its parts are tested, but the process itself was not started.
 */
import { createApp } from './app';
import { createRemoteKeySource } from './auth/jwt';
import { loadConfig } from './config';
import { FieldCipher } from './crypto/fieldCipher';
import { PgStore } from './store/pgStore';

async function main(): Promise<void> {
  // S3/S7: refuse to start if any security setting is missing or the key is not 32 bytes.
  const config = loadConfig(process.env);

  const store = PgStore.fromUrl(config.databaseUrl);
  if (config.initSchema) await store.init();

  const app = createApp({
    store,
    auth: {
      keySource: createRemoteKeySource(config.jwt.jwksUri),
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    },
    fieldCipher: new FieldCipher(config.fieldKey),
  });

  const server = app.listen(config.port, () => {
    console.log(`peer-review-gateway listening on port ${config.port}`);
  });
  // T-16: bound slow clients at the HTTP layer as well.
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.keepAliveTimeout = 5_000;

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      void store.close().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  // Config errors name the variable only; other errors are reduced to their class and code (S9).
  const name = err instanceof Error ? err.name : typeof err;
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  const message = err instanceof Error && /^[A-Z_]+ must /.test(err.message) ? err.message : undefined;
  console.error('Failed to start:', { name, ...(typeof code === 'string' ? { code } : {}), ...(message ? { message } : {}) });
  process.exit(1);
});
