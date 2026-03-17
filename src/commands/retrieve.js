'use strict';

const { loadDocument } = require('../storage/fileStore');
const docQueries = require('../db/queries/documents');
const { log, ACTIONS } = require('../db/queries/auditLog');
const { setState, clearState } = require('../bot/sessionStore');
const logger = require('../utils/logger');

/**
 * Handle RETRIEVE intent.
 * @param {Function} sendReply - Send text message
 * @param {Function} sendDocument - Send file message
 * @param {object} requestingUser - Requesting user DB row
 * @param {object} targetUser - Target user DB row (whose docs to retrieve)
 * @param {string|null} docType - Specific doc type to find
 * @param {string|null} docLabel - Label keyword to search
 */
async function handleRetrieve(sendReply, sendDocument, requestingUser, targetUser, docType, docLabel) {
  // Search documents
  let docs = [];
  if (docType) {
    docs = docQueries.findByOwnerAndType(targetUser.id, docType);
    // Also try label search in case type didn't match
    if (docs.length === 0 && docLabel) {
      docs = docQueries.searchByOwnerAndLabel(targetUser.id, docLabel);
    }
  } else if (docLabel) {
    docs = docQueries.searchByOwnerAndLabel(targetUser.id, docLabel);
  } else {
    docs = docQueries.findByOwner(targetUser.id);
  }

  const ownerText = targetUser.id === requestingUser.id ? 'your' : `${targetUser.display_name}'s`;

  if (docs.length === 0) {
    const what = docLabel || docType || 'documents';
    await sendReply(`I couldn't find any ${what} for ${ownerText === 'your' ? 'you' : targetUser.display_name}. Have you stored it yet?`);
    return;
  }

  if (docs.length === 1) {
    await sendSingleDocument(sendReply, sendDocument, requestingUser, targetUser, docs[0]);
    return;
  }

  // Multiple matches — ask user to choose
  const list = docs.slice(0, 9).map((d, i) => {
    const date = new Date(d.created_at * 1000).toLocaleDateString('en-IN');
    return `${i + 1}. ${d.doc_label} (saved ${date})`;
  }).join('\n');

  setState(requestingUser.phone_number, {
    step: 'AWAITING_DISAMBIG',
    docs: docs.slice(0, 9).map(d => ({ id: d.id, docLabel: d.doc_label, storagePath: d.storage_path, iv: d.iv, authTag: d.auth_tag, mimeType: d.mime_type, originalName: d.original_name, ownerUserId: d.owner_user_id })),
  });

  await sendReply(
    `I found ${docs.length} documents for ${ownerText === 'your' ? 'you' : targetUser.display_name}. Which one?\n\n${list}\n\nReply with the number.`
  );
}

/**
 * Handle disambiguation reply (user picks a number).
 */
async function handleDisambiguation(sendReply, sendDocument, requestingUser, messageText, pendingState) {
  const choice = parseInt(messageText.trim(), 10);
  if (isNaN(choice) || choice < 1 || choice > pendingState.docs.length) {
    await sendReply(`Please reply with a number between 1 and ${pendingState.docs.length}.`);
    return;
  }

  const doc = pendingState.docs[choice - 1];
  clearState(requestingUser.phone_number);

  await sendSingleDocumentByData(sendReply, sendDocument, requestingUser, doc);
}

async function sendSingleDocument(sendReply, sendDocument, requestingUser, targetUser, doc) {
  try {
    const fileBuffer = loadDocument(doc.storage_path, doc.iv, doc.auth_tag);

    log({
      actorUserId: requestingUser.id,
      action: ACTIONS.RETRIEVE,
      targetDocId: doc.id,
      targetUserId: doc.owner_user_id,
    });

    if (requestingUser.id !== targetUser.id) {
      log({
        actorUserId: requestingUser.id,
        action: ACTIONS.ADMIN_ACCESS,
        targetDocId: doc.id,
        targetUserId: doc.owner_user_id,
      });
    }

    const filename = doc.original_name || `${doc.doc_label.replace(/\s+/g, '_')}.${doc.mime_type.split('/')[1] || 'bin'}`;
    await sendDocument(fileBuffer, doc.mime_type, filename, `Here is ${doc.doc_label}`);
    logger.info({ docId: doc.id, actorId: requestingUser.id }, 'Document retrieved');
  } catch (err) {
    logger.error({ err: err.message, docId: doc.id }, 'Failed to load document');
    await sendReply(`Sorry, I had trouble retrieving that document. Please try again.`);
  }
}

async function sendSingleDocumentByData(sendReply, sendDocument, requestingUser, docData) {
  try {
    const fileBuffer = loadDocument(docData.storagePath, docData.iv, docData.authTag);

    log({
      actorUserId: requestingUser.id,
      action: ACTIONS.RETRIEVE,
      targetDocId: docData.id,
      targetUserId: docData.ownerUserId,
    });

    const filename = docData.originalName || `${docData.docLabel.replace(/\s+/g, '_')}.bin`;
    await sendDocument(fileBuffer, docData.mimeType, filename, `Here is ${docData.docLabel}`);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to load document (disambiguation)');
    await sendReply(`Sorry, I had trouble retrieving that document.`);
  }
}

module.exports = { handleRetrieve, handleDisambiguation };
