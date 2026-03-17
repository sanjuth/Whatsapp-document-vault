'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const { documentAnalyzerSystemPrompt } = require('./prompts');
const { withRetry, isRetryableApiError } = require('../utils/retry');
const { hashSensitive } = require('../storage/crypto');
const logger = require('../utils/logger');

let client;

function getClient() {
  if (!client) {
    client = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });
  }
  return client;
}

const MIME_TO_MEDIA_TYPE = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
  'application/pdf': 'application/pdf',
};

/**
 * Analyze a document image/PDF using Claude Vision.
 * Returns structured metadata about the document.
 *
 * @param {Buffer} fileBuffer - Raw file bytes
 * @param {string} mimeType - MIME type of the file
 * @returns {Promise<{documentType, suggestedLabel, docNumberHash, expiryDate, aiConfidence, aiRawResult}>}
 */
async function analyzeDocument(fileBuffer, mimeType) {
  const mediaType = MIME_TO_MEDIA_TYPE[mimeType?.toLowerCase()];
  if (!mediaType) {
    logger.warn({ mimeType }, 'Unsupported mime type for analysis');
    return buildFallback(null);
  }

  const base64 = fileBuffer.toString('base64');

  let response;
  try {
    response = await withRetry(
      () => getClient().messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 512,
        system: documentAnalyzerSystemPrompt(),
        messages: [{
          role: 'user',
          content: [{
            type: 'image',
            source: { type: 'base64', media_type: mediaType, data: base64 },
          }, {
            type: 'text',
            text: 'Please analyze this document and return the JSON metadata.',
          }],
        }],
      }),
      { shouldRetry: isRetryableApiError },
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Document analysis API call failed');
    return buildFallback(null);
  }

  const raw = response.content[0]?.text?.trim();
  if (!raw) return buildFallback(null);

  try {
    const jsonText = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    const parsed = JSON.parse(jsonText);

    // Hash the doc number for deduplication - never store raw
    const docNumberHash = parsed.documentNumberLastFour
      ? hashSensitive(parsed.documentNumberLastFour)
      : null;

    // Parse expiry date to unix timestamp
    let expiryDate = null;
    if (parsed.expiryDate) {
      const ts = Date.parse(parsed.expiryDate);
      if (!isNaN(ts)) expiryDate = Math.floor(ts / 1000);
    }

    logger.debug({ documentType: parsed.documentType, confidence: parsed.confidence }, 'Document analyzed');

    return {
      documentType: parsed.documentType || 'other',
      suggestedLabel: parsed.suggestedLabel || 'Document',
      docNumberHash,
      expiryDate,
      aiConfidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
      aiRawResult: {
        documentType: parsed.documentType,
        suggestedLabel: parsed.suggestedLabel,
        personName: parsed.personName,
        expiryDate: parsed.expiryDate,
        issuingCountry: parsed.issuingCountry,
        notes: parsed.notes,
        // Deliberately exclude documentNumberLastFour from stored result
      },
    };
  } catch (err) {
    logger.error({ raw, err: err.message }, 'Failed to parse document analysis JSON');
    return buildFallback(null);
  }
}

function buildFallback(hint) {
  return {
    documentType: 'other',
    suggestedLabel: hint || 'Document',
    docNumberHash: null,
    expiryDate: null,
    aiConfidence: 0,
    aiRawResult: null,
  };
}

module.exports = { analyzeDocument };
