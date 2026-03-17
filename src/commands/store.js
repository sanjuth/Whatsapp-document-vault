'use strict';

const { v4: uuidv4 } = require('uuid');
const { analyzeDocument } = require('../ai/documentAnalyzer');
const { saveDocument } = require('../storage/fileStore');
const docQueries = require('../db/queries/documents');
const { log, ACTIONS } = require('../db/queries/auditLog');
const { getState, setState, clearState } = require('../bot/sessionStore');
const { isAllowed, getExtension } = require('../utils/mimeTypes');
const logger = require('../utils/logger');

const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE || String(10 * 1024 * 1024), 10);

/**
 * Handle STORE intent from a text message (no media yet).
 * Prompts the user to send the document.
 */
async function handleStoreIntent(ctx, intent, requestingUser) {
  const { docType, docLabel, targetUser } = ctx;

  setState(requestingUser.phone_number, {
    step: 'AWAITING_MEDIA',
    intent: {
      docType: docType || null,
      docLabel: docLabel || null,
      forUserId: targetUser.id,
      forUserName: targetUser.display_name,
    },
  });

  const forWhom = targetUser.id === requestingUser.id
    ? 'your'
    : `${targetUser.display_name}'s`;

  const docDesc = docLabel || docType || 'document';
  await ctx.reply(`Got it! Please send me the ${docDesc} (photo or PDF) and I'll save it as ${forWhom} ${docDesc}.`);
}

/**
 * Handle incoming media when in AWAITING_MEDIA state.
 * Called by messageHandler when media arrives for a pending STORE.
 */
async function handleMediaReceived(sendReply, requestingUser, mediaBuffer, mimeType, originalFilename, pendingIntent) {
  // Validate file
  if (!isAllowed(mimeType)) {
    await sendReply(`Sorry, I can only store photos (JPG, PNG, WebP) and PDFs. This file type isn't supported.`);
    clearState(requestingUser.phone_number);
    return;
  }

  if (mediaBuffer.length > MAX_FILE_SIZE) {
    const limitMB = Math.round(MAX_FILE_SIZE / 1024 / 1024);
    await sendReply(`This file is too large. The maximum size is ${limitMB}MB.`);
    clearState(requestingUser.phone_number);
    return;
  }

  await sendReply('Analyzing and saving your document... please wait a moment.');

  // Run AI analysis
  const analysis = await analyzeDocument(mediaBuffer, mimeType);

  // Determine final doc type and label
  let finalDocType = pendingIntent?.docType || analysis.documentType || 'other';
  let finalDocLabel = pendingIntent?.docLabel || analysis.suggestedLabel || 'Document';

  // If AI suggests a different type than what user said (and with high confidence), note it
  if (
    pendingIntent?.docType &&
    analysis.documentType !== pendingIntent.docType &&
    analysis.aiConfidence > 0.8
  ) {
    finalDocType = analysis.documentType;
    finalDocLabel = analysis.suggestedLabel;
    logger.info(
      { userSaid: pendingIntent.docType, aiSays: analysis.documentType },
      'AI overriding doc type with high confidence',
    );
  }

  const documentId = uuidv4();
  const ownerUserId = pendingIntent?.forUserId || requestingUser.id;

  // Save encrypted file
  const { storagePath, iv, authTag, fileSizeBytes } = saveDocument(ownerUserId, documentId, mediaBuffer);

  // Save metadata to DB
  docQueries.create({
    id: documentId,
    ownerUserId,
    docType: finalDocType,
    docLabel: finalDocLabel,
    originalName: originalFilename || `document${getExtension(mimeType)}`,
    mimeType,
    fileSizeBytes,
    storagePath,
    iv,
    authTag,
    docNumberHash: analysis.docNumberHash,
    expiryDate: analysis.expiryDate,
    aiConfidence: analysis.aiConfidence,
    aiRawResult: analysis.aiRawResult,
    uploadedBy: requestingUser.id,
  });

  // Audit log
  log({
    actorUserId: requestingUser.id,
    action: ACTIONS.STORE,
    targetDocId: documentId,
    targetUserId: ownerUserId,
    details: { docType: finalDocType, docLabel: finalDocLabel },
  });

  clearState(requestingUser.phone_number);

  const ownerName = pendingIntent?.forUserName;
  const ownerText = ownerUserId === requestingUser.id ? 'your' : `${ownerName}'s`;

  let confirmMsg = `✓ Saved as ${ownerText} *${finalDocLabel}*.`;
  if (analysis.expiryDate) {
    const expiry = new Date(analysis.expiryDate * 1000).toLocaleDateString('en-IN', { year: 'numeric', month: 'long' });
    confirmMsg += `\nExpiry: ${expiry}`;
  }
  confirmMsg += `\n\nSay "Send my ${finalDocLabel}" to retrieve it anytime.`;

  await sendReply(confirmMsg);
  logger.info({ documentId, docLabel: finalDocLabel, ownerUserId }, 'Document stored successfully');
}

/**
 * Handle media received with no pending state ("orphan" media).
 * Asks the user to label it.
 */
async function handleOrphanMedia(sendReply, requestingUser, mediaBuffer, mimeType, originalFilename) {
  if (!isAllowed(mimeType)) {
    await sendReply(`Sorry, I can only store photos (JPG, PNG, WebP) and PDFs.`);
    return;
  }

  if (mediaBuffer.length > MAX_FILE_SIZE) {
    const limitMB = Math.round(MAX_FILE_SIZE / 1024 / 1024);
    await sendReply(`This file is too large. Maximum size is ${limitMB}MB.`);
    return;
  }

  // Run analysis proactively
  const analysis = await analyzeDocument(mediaBuffer, mimeType);

  // Store the media buffer in session state (base64 encoded for JSON storage)
  setState(requestingUser.phone_number, {
    step: 'AWAITING_LABEL',
    mediaBase64: mediaBuffer.toString('base64'),
    mimeType,
    originalFilename: originalFilename || null,
    aiSuggestion: analysis,
  });

  if (analysis.documentType !== 'other' && analysis.aiConfidence > 0.6) {
    await sendReply(
      `I think this is your *${analysis.suggestedLabel}*. ` +
      `Is that right? Reply "yes" to save it, or tell me what this document is.`
    );
  } else {
    await sendReply(`What document is this? For example: "Aadhaar card", "Passport", "PAN card"`);
  }
}

/**
 * Handle user's label response when in AWAITING_LABEL state.
 */
async function handleLabelResponse(sendReply, requestingUser, messageText, pendingState) {
  const lower = messageText.toLowerCase().trim();

  // If user confirmed AI suggestion
  if ((lower === 'yes' || lower === 'yeah' || lower === 'correct' || lower === 'right') && pendingState.aiSuggestion) {
    const analysis = pendingState.aiSuggestion;
    const mediaBuffer = Buffer.from(pendingState.mediaBase64, 'base64');
    await handleMediaReceived(
      sendReply, requestingUser, mediaBuffer,
      pendingState.mimeType, pendingState.originalFilename,
      { docType: analysis.documentType, docLabel: analysis.suggestedLabel, forUserId: requestingUser.id },
    );
    return;
  }

  // User provided a label - parse it as a store intent
  const { parseIntent } = require('../ai/intentParser');
  const intent = await parseIntent(messageText);

  const docType = intent.docType || 'other';
  const docLabel = intent.docLabel || messageText;

  const mediaBuffer = Buffer.from(pendingState.mediaBase64, 'base64');
  await handleMediaReceived(
    sendReply, requestingUser, mediaBuffer,
    pendingState.mimeType, pendingState.originalFilename,
    { docType, docLabel, forUserId: requestingUser.id },
  );
}

module.exports = { handleStoreIntent, handleMediaReceived, handleOrphanMedia, handleLabelResponse };
