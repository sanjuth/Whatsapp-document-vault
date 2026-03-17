'use strict';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

function isAllowed(mimeType) {
  return ALLOWED_MIME_TYPES.has(mimeType?.toLowerCase());
}

function getExtension(mimeType) {
  return MIME_TO_EXT[mimeType?.toLowerCase()] || '.bin';
}

function isImage(mimeType) {
  return mimeType?.toLowerCase().startsWith('image/');
}

module.exports = { isAllowed, getExtension, isImage, ALLOWED_MIME_TYPES };
