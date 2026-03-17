'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const { intentParserSystemPrompt } = require('./prompts');
const { withRetry, isRetryableApiError } = require('../utils/retry');
const userQueries = require('../db/queries/users');
const logger = require('../utils/logger');

let client;

function getClient() {
  if (!client) {
    client = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });
  }
  return client;
}

/**
 * Parse a natural language message into a structured intent.
 * Uses claude-3-5-haiku for cost efficiency (text-only task).
 *
 * @param {string} messageText - Raw WhatsApp message
 * @returns {Promise<{action, person, docType, docLabel, confidence}>}
 */
async function parseIntent(messageText) {
  const users = userQueries.findAll();
  const systemPrompt = intentParserSystemPrompt(users);

  const response = await withRetry(
    () => getClient().messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 256,
      system: systemPrompt,
      messages: [{ role: 'user', content: messageText }],
    }),
    { shouldRetry: isRetryableApiError },
  );

  const raw = response.content[0]?.text?.trim();
  if (!raw) {
    logger.warn('Intent parser returned empty response');
    return { action: 'UNKNOWN', person: null, docType: null, docLabel: null, confidence: 0 };
  }

  try {
    // Strip markdown code blocks if present
    const jsonText = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    const parsed = JSON.parse(jsonText);

    logger.debug({ messageText, parsed }, 'Intent parsed');
    return {
      action: parsed.action || 'UNKNOWN',
      person: parsed.person || null,
      docType: parsed.docType || null,
      docLabel: parsed.docLabel || null,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
    };
  } catch (err) {
    logger.error({ raw, err: err.message }, 'Failed to parse intent JSON');
    return { action: 'UNKNOWN', person: null, docType: null, docLabel: null, confidence: 0 };
  }
}

module.exports = { parseIntent };
