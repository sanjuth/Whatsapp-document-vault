'use strict';

const { getDb } = require('../database');

const ACTIONS = {
  STORE: 'STORE',
  RETRIEVE: 'RETRIEVE',
  LIST: 'LIST',
  DELETE: 'DELETE',
  ADMIN_ACCESS: 'ADMIN_ACCESS',
};

function log({ actorUserId, action, targetDocId = null, targetUserId = null, details = null }) {
  getDb().prepare(`
    INSERT INTO audit_log (actor_user_id, action, target_doc_id, target_user_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(actorUserId, action, targetDocId, targetUserId, details ? JSON.stringify(details) : null);
}

function getByActor(actorUserId, limit = 20) {
  return getDb().prepare(`
    SELECT * FROM audit_log WHERE actor_user_id = ? ORDER BY created_at DESC LIMIT ?
  `).all(actorUserId, limit);
}

module.exports = { log, getByActor, ACTIONS };
