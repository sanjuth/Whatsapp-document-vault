'use strict';

const { getDb } = require('../db/database');
const logger = require('../utils/logger');

const TTL_SECONDS = parseInt(process.env.SESSION_TTL_SECONDS || '600', 10);

/**
 * Conversation state manager backed by SQLite.
 * States are ephemeral (TTL-based) but survive process restarts.
 *
 * State shapes:
 * - AWAITING_MEDIA:  { step: 'AWAITING_MEDIA', intent: { docType, docLabel, forUserId } }
 * - AWAITING_LABEL:  { step: 'AWAITING_LABEL', mediaBuffer: <base64>, mimeType: string }
 * - AWAITING_DISAMBIG: { step: 'AWAITING_DISAMBIG', docs: [{ id, docLabel }] }
 * - AWAITING_DELETE_CONFIRM: { step: 'AWAITING_DELETE_CONFIRM', docId: string, docLabel: string }
 */

function getState(phoneNumber) {
  const row = getDb().prepare(`
    SELECT state FROM conversation_state
    WHERE phone_number = ? AND expires_at > unixepoch()
  `).get(phoneNumber);

  if (!row) return null;
  try {
    return JSON.parse(row.state);
  } catch {
    return null;
  }
}

function setState(phoneNumber, state) {
  const expiresAt = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  getDb().prepare(`
    INSERT INTO conversation_state (phone_number, state, expires_at)
    VALUES (?, ?, ?)
    ON CONFLICT(phone_number) DO UPDATE SET state = excluded.state, expires_at = excluded.expires_at
  `).run(phoneNumber, JSON.stringify(state), expiresAt);
}

function clearState(phoneNumber) {
  getDb().prepare('DELETE FROM conversation_state WHERE phone_number = ?').run(phoneNumber);
}

function cleanExpired() {
  const result = getDb().prepare('DELETE FROM conversation_state WHERE expires_at <= unixepoch()').run();
  if (result.changes > 0) {
    logger.debug({ count: result.changes }, 'Cleaned expired conversation states');
  }
}

module.exports = { getState, setState, clearState, cleanExpired };
