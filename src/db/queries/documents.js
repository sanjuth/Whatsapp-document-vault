'use strict';

const { getDb } = require('../database');

function findById(id) {
  return getDb().prepare('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL').get(id);
}

function findByOwner(ownerUserId) {
  return getDb().prepare(`
    SELECT * FROM documents
    WHERE owner_user_id = ? AND deleted_at IS NULL
    ORDER BY created_at DESC
  `).all(ownerUserId);
}

function findByOwnerAndType(ownerUserId, docType) {
  return getDb().prepare(`
    SELECT * FROM documents
    WHERE owner_user_id = ? AND doc_type = ? AND deleted_at IS NULL
    ORDER BY created_at DESC
  `).all(ownerUserId, docType);
}

/**
 * Search documents by owner and a label/type keyword (case-insensitive partial match).
 */
function searchByOwnerAndLabel(ownerUserId, labelKeyword) {
  const pattern = `%${labelKeyword.toLowerCase()}%`;
  return getDb().prepare(`
    SELECT * FROM documents
    WHERE owner_user_id = ?
      AND (lower(doc_label) LIKE ? OR lower(doc_type) LIKE ?)
      AND deleted_at IS NULL
    ORDER BY created_at DESC
  `).all(ownerUserId, pattern, pattern);
}

function create({
  id, ownerUserId, docType, docLabel, originalName, mimeType,
  fileSizeBytes, storagePath, iv, authTag,
  docNumberHash, expiryDate, aiConfidence, aiRawResult, uploadedBy,
}) {
  getDb().prepare(`
    INSERT INTO documents (
      id, owner_user_id, doc_type, doc_label, original_name, mime_type,
      file_size_bytes, storage_path, iv, auth_tag,
      doc_number_hash, expiry_date, ai_confidence, ai_raw_result, uploaded_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, ownerUserId, docType, docLabel, originalName, mimeType,
    fileSizeBytes, storagePath, iv, authTag,
    docNumberHash, expiryDate, aiConfidence,
    aiRawResult ? JSON.stringify(aiRawResult) : null,
    uploadedBy,
  );
  return findById(id);
}

function softDelete(id, actorUserId) {
  getDb().prepare(`
    UPDATE documents SET deleted_at = unixepoch(), updated_at = unixepoch()
    WHERE id = ? AND deleted_at IS NULL
  `).run(id);
}

function countByOwner(ownerUserId) {
  return getDb().prepare(`
    SELECT COUNT(*) as count FROM documents
    WHERE owner_user_id = ? AND deleted_at IS NULL
  `).get(ownerUserId).count;
}

module.exports = {
  findById,
  findByOwner,
  findByOwnerAndType,
  searchByOwnerAndLabel,
  create,
  softDelete,
  countByOwner,
};
