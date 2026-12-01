/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S3 and S7, T-07: read DATABASE_URL, JWT_JWK_SET_URI, JWT_ISSUER, JWT_AUDIENCE and FIELD_ENCRYPTION_KEY from the environment with no defaults, and refuse to start if any is missing or the key is not 32 bytes of base64. Error messages name the variable but never echo its value.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/auth.test.ts (S3 configuration block); npm test run by Claude Code on 2026-11-30 passed. server.ts was not started in this session.
 * Confidence: Medium-high. Small and fully tested; not exercised in the Docker container.
 */

export interface ServiceConfig {
  databaseUrl: string;
  port: number;
  /** Skip CREATE TABLE at startup when the app runs as a least-privilege role (README, T-07). */
  initSchema: boolean;
  jwt: { jwksUri: string; issuer: string; audience: string };
  fieldKey: Buffer;
}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const v = env[name];
  if (v === undefined || v.trim() === '') throw new Error(`${name} must be set`);
  return v.trim();
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** FIELD_ENCRYPTION_KEY: standard base64 of exactly 32 random bytes. */
export function parseFieldKey(value: string): Buffer {
  const key = BASE64_RE.test(value) && value.length % 4 === 0 ? Buffer.from(value, 'base64') : Buffer.alloc(0);
  if (key.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY must be the base64 encoding of exactly 32 bytes');
  return key;
}

export function loadConfig(env: Env): ServiceConfig {
  const databaseUrl = required(env, 'DATABASE_URL');
  const jwksUri = required(env, 'JWT_JWK_SET_URI');
  let parsed: URL;
  try {
    parsed = new URL(jwksUri);
  } catch {
    throw new Error('JWT_JWK_SET_URI must be an absolute URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('JWT_JWK_SET_URI must be an http or https URL');
  }
  const issuer = required(env, 'JWT_ISSUER');
  const audience = required(env, 'JWT_AUDIENCE');
  const fieldKey = parseFieldKey(required(env, 'FIELD_ENCRYPTION_KEY'));

  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535');

  return {
    databaseUrl,
    port,
    initSchema: env.DB_INIT_SCHEMA !== 'false',
    jwt: { jwksUri, issuer, audience },
    fieldKey,
  };
}
