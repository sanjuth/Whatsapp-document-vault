'use strict';

const path = require('path');

const STORAGE_ROOT = path.resolve(__dirname, '../../storage');

/**
 * Get the full filesystem path for an encrypted document file.
 * Structure: storage/{userId}/{documentId}.enc
 */
function getDocumentPath(userId, documentId) {
  return path.join(STORAGE_ROOT, String(userId), `${documentId}.enc`);
}

/**
 * Get the relative storage path (stored in DB).
 */
function getRelativePath(userId, documentId) {
  return path.join(String(userId), `${documentId}.enc`);
}

/**
 * Resolve an absolute path from a relative storage path.
 */
function resolveStoragePath(relativePath) {
  const resolved = path.resolve(STORAGE_ROOT, relativePath);
  // Security: ensure path stays within STORAGE_ROOT (prevent path traversal)
  if (!resolved.startsWith(STORAGE_ROOT + path.sep) && resolved !== STORAGE_ROOT) {
    throw new Error('Invalid storage path: path traversal detected');
  }
  return resolved;
}

module.exports = { getDocumentPath, getRelativePath, resolveStoragePath, STORAGE_ROOT };
