'use strict';

const { getDb } = require('../database');

function findByPhone(phoneNumber) {
  return getDb().prepare('SELECT * FROM users WHERE phone_number = ?').get(phoneNumber);
}

function findById(id) {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function findAll() {
  return getDb().prepare('SELECT * FROM users ORDER BY display_name').all();
}

function create({ phoneNumber, displayName, role = 'user', aliases = [] }) {
  const stmt = getDb().prepare(`
    INSERT INTO users (phone_number, display_name, role, aliases)
    VALUES (?, ?, ?, ?)
  `);
  const result = stmt.run(phoneNumber, displayName, role, JSON.stringify(aliases));
  return findById(result.lastInsertRowid);
}

function updateLastSeen(phoneNumber) {
  getDb().prepare('UPDATE users SET last_seen_at = unixepoch() WHERE phone_number = ?').run(phoneNumber);
}

function updateDisplayName(id, displayName) {
  getDb().prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, id);
}

function updateRole(id, role) {
  getDb().prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
}

function updateAliases(id, aliases) {
  getDb().prepare('UPDATE users SET aliases = ? WHERE id = ?').run(JSON.stringify(aliases), id);
}

/**
 * Find a user whose display_name or aliases match the given name string.
 * Case-insensitive.
 */
function findByAlias(nameText) {
  const normalized = nameText.toLowerCase().trim();
  const all = findAll();
  return all.find(user => {
    if (user.display_name.toLowerCase() === normalized) return true;
    try {
      const aliases = JSON.parse(user.aliases || '[]');
      return aliases.some(a => a.toLowerCase() === normalized);
    } catch {
      return false;
    }
  }) || null;
}

/**
 * Get or create a user by phone number. Auto-registers new users.
 */
function getOrCreate(phoneNumber, displayName) {
  const existing = findByPhone(phoneNumber);
  if (existing) return existing;
  return create({ phoneNumber, displayName: displayName || phoneNumber });
}

module.exports = {
  findByPhone,
  findById,
  findAll,
  create,
  updateLastSeen,
  updateDisplayName,
  updateRole,
  updateAliases,
  findByAlias,
  getOrCreate,
};
