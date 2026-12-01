/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S7: AES-256-GCM field encryption for review comments and criterion feedback with Node's crypto module, a fresh random 96-bit nonce per value, and nonce, ciphertext and tag stored together in one versioned string.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/security.test.ts (S7 block: round trip, random nonce, tamper and wrong-context rejection, key length) and the encrypted-at-rest assertions; npm test run by Claude Code on 2026-11-30 passed.
 * Confidence: Medium-high. Uses only the platform AES-GCM primitive with standard parameters; the format and key handling have not been reviewed by the author.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const NONCE_BYTES = 12; // 96-bit nonce, the size GCM is designed for.
const TAG_BYTES = 16;

/**
 * Encrypts single text fields. Stored format: "v1:<nonce>:<ciphertext>:<tag>", each part base64url.
 * The context (for example "review:<id>:comments") is bound as additional authenticated data,
 * so a ciphertext copied to another record or field fails to decrypt.
 */
export class FieldCipher {
  readonly #key: Buffer;

  constructor(key: Buffer) {
    if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
      throw new Error(`Field encryption key must be exactly ${KEY_BYTES} bytes`);
    }
    this.#key = Buffer.from(key);
  }

  encrypt(plaintext: string, context: string): string {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.#key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, nonce.toString('base64url'), ciphertext.toString('base64url'), tag.toString('base64url')].join(':');
  }

  /** Throws (without echoing the value) if the format, version, tag or context does not match. */
  decrypt(value: string, context: string): string {
    const parts = value.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) throw new Error('Unsupported encrypted field format');
    const nonce = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) throw new Error('Unsupported encrypted field format');
    const decipher = createDecipheriv(ALGORITHM, this.#key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  encryptNullable(plaintext: string | null, context: string): string | null {
    return plaintext === null ? null : this.encrypt(plaintext, context);
  }

  decryptNullable(value: string | null, context: string): string | null {
    return value === null ? null : this.decrypt(value, context);
  }
}
