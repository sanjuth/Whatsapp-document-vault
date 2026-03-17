#!/usr/bin/env node
'use strict';

require('dotenv').config();

const { initDb, closeDb } = require('../src/db/database');
const userQueries = require('../src/db/queries/users');
const { isAdmin, getAdminPhones } = require('../src/auth/permissions');
const logger = require('../src/utils/logger');

function run() {
  logger.info('Running database migrations...');
  initDb();

  // Bootstrap admin users from ADMIN_PHONES env var
  const adminPhones = getAdminPhones();
  for (const phone of adminPhones) {
    const existing = userQueries.findByPhone(phone);
    if (!existing) {
      logger.info({ phone }, 'Registering admin user from ADMIN_PHONES');
      userQueries.create({ phoneNumber: phone, displayName: `Admin ${phone.slice(-4)}`, role: 'admin' });
    } else if (existing.role !== 'admin') {
      logger.info({ phone, name: existing.display_name }, 'Promoting existing user to admin');
      userQueries.updateRole(existing.id, 'admin');
    }
  }

  logger.info('Migration complete.');
  closeDb();
}

run();
