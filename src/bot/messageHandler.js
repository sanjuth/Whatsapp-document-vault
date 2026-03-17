'use strict';

const { parseIntent } = require('../ai/intentParser');
const { resolvePersonToUser } = require('../auth/permissions');
const userQueries = require('../db/queries/users');
const { getState, clearState } = require('./sessionStore');
const storeCmd = require('../commands/store');
const retrieveCmd = require('../commands/retrieve');
const listCmd = require('../commands/list');
const deleteCmd = require('../commands/delete');
const adminCmd = require('../commands/admin');
const { isAllowed } = require('../utils/mimeTypes');
const logger = require('../utils/logger');

// Ignore messages older than 30 seconds (replay protection at startup)
const STARTUP_TIME = Math.floor(Date.now() / 1000);
const REPLAY_WINDOW_SEC = 30;

/**
 * Central message handler. Called for every incoming WhatsApp message.
 *
 * @param {object} message - Normalized message object
 * @param {string} message.from - Sender's phone (E.164)
 * @param {string|null} message.text - Text content (if any)
 * @param {Buffer|null} message.mediaBuffer - Media bytes (if any)
 * @param {string|null} message.mimeType - Media MIME type
 * @param {string|null} message.originalFilename - Original filename
 * @param {number} message.timestamp - Unix timestamp of message
 * @param {Function} message.reply - async (text: string) => void
 * @param {Function} message.sendDocument - async (buffer, mimeType, filename, caption) => void
 */
async function handleMessage(message) {
  const { from, text, mediaBuffer, mimeType, originalFilename, timestamp, reply, sendDocument } = message;

  // Replay protection: ignore stale messages from before startup
  if (timestamp < STARTUP_TIME - REPLAY_WINDOW_SEC) {
    logger.debug({ from, age: STARTUP_TIME - timestamp }, 'Ignoring stale message');
    return;
  }

  // Auto-register or look up sender
  const requestingUser = userQueries.getOrCreate(from, formatPhoneAsName(from));
  userQueries.updateLastSeen(from);

  logger.info({ from, displayName: requestingUser.display_name, hasMedia: !!mediaBuffer, textPreview: text?.slice(0, 50) }, 'Message received');

  try {
    // Check for active conversation state
    const sessionState = getState(from);

    if (sessionState) {
      await handleStatefulMessage(message, requestingUser, sessionState);
      return;
    }

    // No active state — route by content type
    if (mediaBuffer && isAllowed(mimeType)) {
      // Media with no pending state
      await storeCmd.handleOrphanMedia(reply, requestingUser, mediaBuffer, mimeType, originalFilename);
      return;
    }

    if (text) {
      await handleTextMessage(message, requestingUser);
      return;
    }

    // Unsupported message type (sticker, location, etc.)
    await reply(`I can only handle text messages, photos, and PDFs. Say "help" if you need guidance.`);

  } catch (err) {
    logger.error({ err: err.message, stack: err.stack, from }, 'Unhandled error in message handler');
    await reply(`Sorry, something went wrong. Please try again in a moment.`).catch(() => {});
  }
}

/**
 * Route messages when there's an active conversation state.
 */
async function handleStatefulMessage(message, requestingUser, sessionState) {
  const { from, text, mediaBuffer, mimeType, originalFilename, reply, sendDocument } = message;

  // Handle cancellation
  if (text && /^(cancel|stop|never mind|nevermind|quit|exit)/i.test(text.trim())) {
    clearState(from);
    await reply(`OK, cancelled. Is there anything else I can help you with?`);
    return;
  }

  switch (sessionState.step) {
    case 'AWAITING_MEDIA':
      if (mediaBuffer && isAllowed(mimeType)) {
        await storeCmd.handleMediaReceived(reply, requestingUser, mediaBuffer, mimeType, originalFilename, sessionState.intent);
      } else {
        await reply(`Please send the document as a photo or PDF. Say "cancel" to stop.`);
      }
      break;

    case 'AWAITING_LABEL':
      if (text) {
        await storeCmd.handleLabelResponse(reply, requestingUser, text, sessionState);
      } else if (mediaBuffer && isAllowed(mimeType)) {
        // New media — replace pending
        await storeCmd.handleOrphanMedia(reply, requestingUser, mediaBuffer, mimeType, originalFilename);
      } else {
        await reply(`Please tell me what this document is. For example: "Aadhaar card" or "Passport"`);
      }
      break;

    case 'AWAITING_DISAMBIG':
      if (text) {
        await retrieveCmd.handleDisambiguation(reply, sendDocument, requestingUser, text, sessionState);
      }
      break;

    case 'AWAITING_DELETE_CONFIRM':
      if (text) {
        await deleteCmd.handleDeleteConfirm(reply, requestingUser, text, sessionState);
      }
      break;

    case 'AWAITING_DELETE_CHOICE':
      if (text) {
        await deleteCmd.handleDeleteChoice(reply, requestingUser, text, sessionState);
      }
      break;

    default:
      clearState(from);
      await handleTextMessage(message, requestingUser);
  }
}

/**
 * Route text messages to the appropriate command handler based on NLP intent.
 */
async function handleTextMessage(message, requestingUser) {
  const { from, text, reply, sendDocument } = message;

  const intent = await parseIntent(text);
  logger.debug({ intent, from }, 'Intent parsed');

  // Resolve target person
  const targetUser = resolvePersonToUser(intent.person, from);

  if (intent.person && !targetUser) {
    await reply(`I couldn't find anyone named "${intent.person}" in the vault. Say "list all users" to see who's registered.`);
    return;
  }

  const effectiveTarget = targetUser || requestingUser;

  // Check cross-user access for non-admins
  if (effectiveTarget.id !== requestingUser.id) {
    const { isAdmin } = require('../auth/permissions');
    if (!isAdmin(from)) {
      await reply(`You can only access your own documents. If you need someone else's documents, ask an admin.`);
      return;
    }
  }

  switch (intent.action) {
    case 'STORE':
      await storeCmd.handleStoreIntent(
        {
          reply,
          docType: intent.docType,
          docLabel: intent.docLabel,
          targetUser: effectiveTarget,
        },
        intent,
        requestingUser,
      );
      break;

    case 'RETRIEVE':
      await retrieveCmd.handleRetrieve(
        reply, sendDocument,
        requestingUser, effectiveTarget,
        intent.docType, intent.docLabel,
      );
      break;

    case 'LIST':
      if (intent.person === 'all' || /all users/i.test(text)) {
        await listCmd.handleAdminListAll(reply, requestingUser);
      } else {
        await listCmd.handleList(reply, requestingUser, effectiveTarget);
      }
      break;

    case 'DELETE':
      await deleteCmd.handleDelete(reply, requestingUser, effectiveTarget, intent.docType, intent.docLabel);
      break;

    case 'HELP':
    default:
      if (intent.action === 'UNKNOWN' && intent.confidence < 0.3) {
        await reply(
          `I'm not sure what you mean. Here's what I can do:\n\n` +
          `• Send me a photo/PDF to store a document\n` +
          `• "Send my Aadhaar" to retrieve a document\n` +
          `• "List my documents" to see what's stored\n\n` +
          `Say "help" for full instructions.`
        );
      } else {
        await adminCmd.handleHelp(reply, requestingUser);
      }
  }
}

function formatPhoneAsName(phone) {
  // Fallback display name when a new user messages for the first time
  return `User ${phone.slice(-4)}`;
}

module.exports = { handleMessage };
