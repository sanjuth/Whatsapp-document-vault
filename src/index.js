'use strict';

require('dotenv').config();

const logger = require('./utils/logger');
const { initCrypto } = require('./storage/crypto');
const { initDb, closeDb } = require('./db/database');
const { startBot, stopBot } = require('./bot/client');

async function main() {
  logger.info('Starting WhatsApp Document Vault Bot...');

  // Validate required environment variables
  const required = ['CLAUDE_API_KEY', 'ENCRYPTION_PASSPHRASE', 'ENCRYPTION_SALT'];
  for (const key of required) {
    if (!process.env[key]) {
      logger.error(`Missing required environment variable: ${key}`);
      logger.error('Please copy .env.example to .env and fill in the values.');
      process.exit(1);
    }
  }

  // Initialize encryption (derives master key into memory)
  initCrypto();
  logger.info('Encryption initialized');

  // Initialize database
  initDb();
  logger.info('Database initialized');

  // Start WhatsApp bot
  await startBot();

  // Graceful shutdown
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function shutdown() {
  logger.info('Shutting down...');
  stopBot();
  closeDb();
  process.exit(0);
}

main().catch(err => {
  logger.error({ err: err.message, stack: err.stack }, 'Fatal startup error');
  process.exit(1);
});
