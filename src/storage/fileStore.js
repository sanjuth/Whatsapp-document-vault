'use strict';

const fs = require('fs');
const path = require('path');
const { encrypt, decrypt } = require('./crypto');
const { getDocumentPath, getRelativePath, resolveStoragePath, STORAGE_ROOT } = require('./paths');
const logger = require('../utils/logger');

/**
 * Save an encrypted document to disk.
 * @param {number} userId - Owner's DB user id
 * @param {string} documentId - UUID for this document
 * @param {Buffer} fileBuffer - Raw file bytes
 * @returns {{ storagePath: string, iv: string, authTag: string, fileSizeBytes: number }}
 */
function saveDocument(userId, documentId, fileBuffer) {
  const { encrypted, iv, authTag } = encrypt(fileBuffer);

  const userDir = path.join(STORAGE_ROOT, String(userId));
  fs.mkdirSync(userDir, { recursive: true, mode: 0o700 });

  const fullPath = getDocumentPath(userId, documentId);
  fs.writeFileSync(fullPath, encrypted, { mode: 0o600 });

  logger.debug({ userId, documentId, bytes: encrypted.length }, 'Document saved to disk');

  return {
    storagePath: getRelativePath(userId, documentId),
    iv,
    authTag,
    fileSizeBytes: fileBuffer.length,
  };
}

/**
 * Load and decrypt a document from disk.
 * @param {string} storagePath - Relative path from documents table
 * @param {string} iv - Hex IV from documents table
 * @param {string} authTag - Hex auth tag from documents table
 * @returns {Buffer} Decrypted file bytes
 */
function loadDocument(storagePath, iv, authTag) {
  const fullPath = resolveStoragePath(storagePath);

  if (!fs.existsSync(fullPath)) {
    throw new Error(`Document file not found: ${storagePath}`);
  }

  const encryptedBuffer = fs.readFileSync(fullPath);
  return decrypt(encryptedBuffer, iv, authTag);
}

/**
 * Delete a document file from disk (used when soft-deleting from DB).
 */
function deleteDocument(storagePath) {
  const fullPath = resolveStoragePath(storagePath);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
    logger.debug({ storagePath }, 'Document file deleted from disk');
  }
}

module.exports = { saveDocument, loadDocument, deleteDocument };
