'use strict';

const userQueries = require('../db/queries/users');

/**
 * Admin phone numbers from .env (bootstrap list before DB is populated).
 */
function getAdminPhones() {
  const raw = process.env.ADMIN_PHONES || '';
  return raw.split(',').map(p => p.trim()).filter(Boolean);
}

/**
 * Check if a phone number belongs to an admin user.
 * Checks both .env bootstrap list and DB role.
 */
function isAdmin(phoneNumber) {
  if (getAdminPhones().includes(phoneNumber)) return true;
  const user = userQueries.findByPhone(phoneNumber);
  return user?.role === 'admin';
}

/**
 * Check if a requesting user can access a document owned by targetUserId.
 */
function canAccessDocument(requestingPhone, targetUserId) {
  if (isAdmin(requestingPhone)) return true;
  const requestingUser = userQueries.findByPhone(requestingPhone);
  return requestingUser?.id === targetUserId;
}

/**
 * Resolve a person name/alias to a user object.
 * Admins can resolve any person. Regular users can only resolve themselves.
 *
 * @param {string} personName - Name or alias from parsed intent (null = self)
 * @param {string} requestingPhone - Requester's phone number
 * @returns {object|null} User object or null if not found / not permitted
 */
function resolvePersonToUser(personName, requestingPhone) {
  const requestingUser = userQueries.findByPhone(requestingPhone);
  if (!requestingUser) return null;

  // If no person specified, default to self
  if (!personName) return requestingUser;

  // Check if it refers to self
  const selfNames = ['me', 'my', 'myself', 'i'];
  if (selfNames.includes(personName.toLowerCase())) return requestingUser;

  // Regular users cannot access others' documents
  if (!isAdmin(requestingPhone)) {
    return null; // signal: access denied
  }

  // Admin: resolve by alias/name
  return userQueries.findByAlias(personName);
}

module.exports = { isAdmin, canAccessDocument, resolvePersonToUser, getAdminPhones };
