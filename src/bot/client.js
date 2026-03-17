'use strict';

const path = require('path');
const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  getContentType,
} = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
const { handleMessage } = require('./messageHandler');
const { cleanExpired } = require('./sessionStore');
const logger = require('../utils/logger');

const AUTH_DIR = path.resolve(__dirname, '../../auth/baileys_auth');

let sock = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

  sock = makeWASocket({
    auth: state,
    printQRInTerminal: false, // We handle QR display ourselves
    browser: ['WhatsApp Vault', 'Safari', '1.0.0'],
    syncFullHistory: false,
    getMessage: async () => undefined, // Minimal message store
    logger: require('pino')({ level: 'silent' }), // Suppress Baileys internal logs
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info('\n--- SCAN THIS QR CODE IN WHATSAPP ---');
      qrcode.generate(qr, { small: true });
      logger.info('Go to WhatsApp → Settings → Linked Devices → Link a Device');
    }

    if (connection === 'open') {
      reconnectAttempts = 0;
      logger.info('WhatsApp connection established successfully');
      // Clean expired session states periodically
      setInterval(cleanExpired, 5 * 60 * 1000); // every 5 minutes
    }

    if (connection === 'close') {
      const reason = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = reason !== DisconnectReason.loggedOut;

      logger.warn({ reason, shouldReconnect }, 'WhatsApp connection closed');

      if (reason === DisconnectReason.loggedOut) {
        logger.error('Bot was logged out. Please delete auth/baileys_auth/ and restart to re-scan QR.');
        process.exit(1);
      }

      if (shouldReconnect && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
        logger.info({ attempt: reconnectAttempts, delay }, 'Reconnecting...');
        setTimeout(startBot, delay);
      } else if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        logger.error('Max reconnection attempts reached. Please restart the bot manually.');
        process.exit(1);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      await processMessage(msg).catch(err => {
        logger.error({ err: err.message }, 'Error processing message');
      });
    }
  });
}

async function processMessage(rawMsg) {
  // Ignore messages from self, groups, broadcast
  if (rawMsg.key.fromMe) return;
  if (rawMsg.key.remoteJid.endsWith('@g.us')) return; // group chat
  if (rawMsg.key.remoteJid === 'status@broadcast') return;

  const from = rawMsg.key.remoteJid.replace(/@s\.whatsapp\.net$/, '');
  const phone = from.startsWith('+') ? from : `+${from}`;
  const timestamp = rawMsg.messageTimestamp;

  const contentType = getContentType(rawMsg.message);
  let text = null;
  let mediaBuffer = null;
  let mimeType = null;
  let originalFilename = null;

  if (contentType === 'conversation') {
    text = rawMsg.message.conversation;
  } else if (contentType === 'extendedTextMessage') {
    text = rawMsg.message.extendedTextMessage?.text;
  } else if (contentType === 'imageMessage') {
    const imgMsg = rawMsg.message.imageMessage;
    mimeType = imgMsg.mimetype;
    text = imgMsg.caption || null;
    mediaBuffer = await downloadMediaMessage(rawMsg, 'buffer', {}, { logger: require('pino')({ level: 'silent' }) });
  } else if (contentType === 'documentMessage') {
    const docMsg = rawMsg.message.documentMessage;
    mimeType = docMsg.mimetype;
    originalFilename = docMsg.fileName || null;
    text = docMsg.caption || null;
    mediaBuffer = await downloadMediaMessage(rawMsg, 'buffer', {}, { logger: require('pino')({ level: 'silent' }) });
  } else if (contentType === 'videoMessage') {
    await sendReplyFn(`Sorry, I can't store videos. Please send photos or PDFs only.`);
    return;
  } else {
    // Unsupported type (sticker, audio, etc.) — pass through with no content
  }

  // Build reply/sendDocument helpers
  const sendReplyFn = async (replyText) => {
    await sock.sendMessage(rawMsg.key.remoteJid, { text: replyText });
  };

  const sendDocumentFn = async (buffer, mime, filename, caption) => {
    await sock.sendMessage(rawMsg.key.remoteJid, {
      document: buffer,
      mimetype: mime,
      fileName: filename,
      caption: caption || '',
    });
  };

  await handleMessage({
    from: phone,
    text,
    mediaBuffer,
    mimeType,
    originalFilename,
    timestamp: Number(timestamp),
    reply: sendReplyFn,
    sendDocument: sendDocumentFn,
  });
}

function stopBot() {
  if (sock) {
    sock.end();
    sock = null;
  }
}

module.exports = { startBot, stopBot };
