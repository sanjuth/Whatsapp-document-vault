'use strict';

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32; // 256 bits
const IV_LENGTH = 12;  // 96 bits (recommended for GCM)
const AUTH_TAG_LENGTH = 16; // 128 bits
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_DIGEST = 'sha256';

let masterKey = null;

/**
 * Derive and cache the master encryption key.
 * Must be called once at startup before any encrypt/decrypt operations.
 */
function initCrypto() {
  const passphrase = process.env.ENCRYPTION_PASSPHRASE;
  const saltHex = process.env.ENCRYPTION_SALT;

  if (!passphrase || !saltHex) {
    throw new Error('ENCRYPTION_PASSPHRASE and ENCRYPTION_SALT must be set in .env');
  }

  const salt = Buffer.from(saltHex, 'hex');
  masterKey = crypto.pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, KEY_LENGTH, PBKDF2_DIGEST);
}

function getMasterKey() {
  if (!masterKey) throw new Error('Crypto not initialized. Call initCrypto() first.');
  return masterKey;
}

/**
 * Encrypt a buffer. Returns { encrypted: Buffer, iv: string (hex), authTag: string (hex) }
 */
function encrypt(plaintext) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getMasterKey(), iv);

  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encrypted,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
  };
}

/**
 * Decrypt a buffer. Throws if tampered (auth tag mismatch).
 */
function decrypt(encryptedBuffer, ivHex, authTagHex) {
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKey(), iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
}

/**
 * SHA-256 hash a string (for doc number storage - never store raw doc numbers).
 */
function hashSensitive(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = { initCrypto, encrypt, decrypt, hashSensitive };
