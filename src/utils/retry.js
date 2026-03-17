'use strict';

const logger = require('./logger');

/**
 * Retry a function with exponential backoff.
 * @param {Function} fn - Async function to retry
 * @param {Object} opts
 * @param {number} opts.maxAttempts - Max retry attempts (default: 3)
 * @param {number} opts.baseDelayMs - Base delay in ms (default: 1000)
 * @param {Function} opts.shouldRetry - Return true if error is retryable
 */
async function withRetry(fn, { maxAttempts = 3, baseDelayMs = 1000, shouldRetry = () => true } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts || !shouldRetry(err)) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      logger.warn({ attempt, delay, error: err.message }, 'Retrying after error');
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function isRetryableApiError(err) {
  // Retry on rate limits and server errors, not on auth or bad requests
  const status = err?.status || err?.statusCode;
  return status === 429 || status >= 500;
}

module.exports = { withRetry, isRetryableApiError };
