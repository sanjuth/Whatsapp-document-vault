'use strict';

const docQueries = require('../db/queries/documents');
const { deleteDocument } = require('../storage/fileStore');
const { log, ACTIONS } = require('../db/queries/auditLog');
const { setState, clearState } = require('../bot/sessionStore');
const logger = require('../utils/logger');

/**
 * Handle DELETE intent — find matching docs and ask for confirmation.
 */
async function handleDelete(sendReply, requestingUser, targetUser, docType, docLabel) {
  let docs = [];
  if (docType) {
    docs = docQueries.findByOwnerAndType(targetUser.id, docType);
  } else if (docLabel) {
    docs = docQueries.searchByOwnerAndLabel(targetUser.id, docLabel);
  }

  if (docs.length === 0) {
    await sendReply(`I couldn't find that document to delete.`);
    return;
  }

  if (docs.length > 1) {
    // Ask which one
    const list = docs.slice(0, 9).map((d, i) => `${i + 1}. ${d.doc_label}`).join('\n');
    setState(requestingUser.phone_number, {
      step: 'AWAITING_DELETE_CHOICE',
      docs: docs.slice(0, 9).map(d => ({ id: d.id, docLabel: d.doc_label, storagePath: d.storage_path })),
    });
    await sendReply(`Which document do you want to delete?\n\n${list}\n\nReply with the number.`);
    return;
  }

  const doc = docs[0];
  setState(requestingUser.phone_number, {
    step: 'AWAITING_DELETE_CONFIRM',
    docId: doc.id,
    docLabel: doc.doc_label,
    storagePath: doc.storage_path,
  });

  await sendReply(
    `Are you sure you want to delete *${doc.doc_label}*? This cannot be undone.\n\nReply "yes" to confirm or "no" to cancel.`
  );
}

/**
 * Handle delete confirmation.
 */
async function handleDeleteConfirm(sendReply, requestingUser, messageText, pendingState) {
  const lower = messageText.toLowerCase().trim();

  if (lower === 'yes' || lower === 'confirm' || lower === 'delete') {
    try {
      docQueries.softDelete(pendingState.docId);
      deleteDocument(pendingState.storagePath);
      log({
        actorUserId: requestingUser.id,
        action: ACTIONS.DELETE,
        targetDocId: pendingState.docId,
      });
      clearState(requestingUser.phone_number);
      await sendReply(`*${pendingState.docLabel}* has been deleted.`);
      logger.info({ docId: pendingState.docId, actorId: requestingUser.id }, 'Document deleted');
    } catch (err) {
      logger.error({ err: err.message }, 'Delete failed');
      clearState(requestingUser.phone_number);
      await sendReply(`Sorry, something went wrong while deleting. Please try again.`);
    }
  } else {
    clearState(requestingUser.phone_number);
    await sendReply(`Deletion cancelled. *${pendingState.docLabel}* is still safe.`);
  }
}

/**
 * Handle delete choice when multiple docs matched.
 */
async function handleDeleteChoice(sendReply, requestingUser, messageText, pendingState) {
  const choice = parseInt(messageText.trim(), 10);
  if (isNaN(choice) || choice < 1 || choice > pendingState.docs.length) {
    await sendReply(`Please reply with a number between 1 and ${pendingState.docs.length}.`);
    return;
  }

  const doc = pendingState.docs[choice - 1];
  setState(requestingUser.phone_number, {
    step: 'AWAITING_DELETE_CONFIRM',
    docId: doc.id,
    docLabel: doc.docLabel,
    storagePath: doc.storagePath,
  });

  await sendReply(
    `Are you sure you want to delete *${doc.docLabel}*? Reply "yes" to confirm or "no" to cancel.`
  );
}

module.exports = { handleDelete, handleDeleteConfirm, handleDeleteChoice };
