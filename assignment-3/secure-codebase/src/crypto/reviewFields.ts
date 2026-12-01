/*
 * Tool: Claude Code (claude-opus-5-5), 2026-11-30
 * Prompt Summary: PA3 secure-by-design prompt, S7: the designated sensitive fields of a review (comments and the feedback text of each criterion score) are encrypted before the review is handed to the store and decrypted only for a review that is being returned to an authorized caller. Scores and points stay in clear.
 * AI Contribution: 100%
 * Human Modifications: None. Not yet reviewed by the author.
 * Verification: covered by test/security.test.ts (S7 block: ciphertext in MemoryStore, plaintext to author, teaching faculty and admin, re-encryption on update, null handling); npm test run by Claude Code on 2026-11-30 passed.
 * Confidence: Medium-high. Small and tested; PgStore persistence of the ciphertext was not run against a database.
 */
import type { Review } from '../domain/types';
import type { FieldCipher } from './fieldCipher';

// Contexts bind each ciphertext to its review and field (AES-GCM additional authenticated data).
const commentsContext = (reviewId: string) => `review:${reviewId}:comments`;
const feedbackContext = (reviewId: string, criterionId: string) => `review:${reviewId}:feedback:${criterionId}`;

/** Returns a copy of the review with comments and feedback encrypted, ready for the store. */
export function sealReview(review: Review, cipher: FieldCipher): Review {
  return {
    ...review,
    comments: cipher.encryptNullable(review.comments, commentsContext(review.id)),
    scores: review.scores.map((s) => ({
      ...s,
      feedback: cipher.encryptNullable(s.feedback, feedbackContext(review.id, s.criterion_id)),
    })),
  };
}

/** Returns a copy of a stored review with comments and feedback decrypted. Call only for reviews being returned. */
export function openReview(review: Review, cipher: FieldCipher): Review {
  return {
    ...review,
    comments: cipher.decryptNullable(review.comments, commentsContext(review.id)),
    scores: review.scores.map((s) => ({
      ...s,
      feedback: cipher.decryptNullable(s.feedback, feedbackContext(review.id, s.criterion_id)),
    })),
  };
}
