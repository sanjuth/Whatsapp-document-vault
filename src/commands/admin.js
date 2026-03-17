'use strict';

const userQueries = require('../db/queries/users');
const { isAdmin } = require('../auth/permissions');

const HELP_TEXT = `*WhatsApp Document Vault - Help*

*Storing documents:*
• Send a photo/PDF — I'll ask what it is
• "Save this as my Aadhaar card"
• "Store this for Mom" _(admin only)_

*Retrieving documents:*
• "Send me my passport"
• "Get my Aadhaar card"
• "Send Mom's PAN card" _(admin only)_

*Listing documents:*
• "What documents do you have?"
• "List my documents"
• "Show all users" _(admin only)_

*Deleting documents:*
• "Delete my driving license"

*Tips:*
• You can say things naturally — I understand plain English
• Documents are stored encrypted and only you can access yours
• Say "help" anytime to see this message`;

const ADMIN_HELP_TEXT = `*Admin Commands:*

• "List all users" — see all users and doc counts
• "Show [person]'s documents" — list anyone's docs
• "Send [person]'s [document]" — retrieve for anyone
• "Add user [name] [phone]" — register a new user
• "Make [name] an admin" — promote user to admin`;

async function handleHelp(sendReply, requestingUser) {
  let msg = HELP_TEXT;
  if (isAdmin(requestingUser.phone_number)) {
    msg += '\n\n' + ADMIN_HELP_TEXT;
  }
  await sendReply(msg);
}

/**
 * Admin: add a new user manually (before they message the bot).
 * Format: "Add user Mom +919876543210"
 */
async function handleAddUser(sendReply, requestingUser, displayName, phoneNumber) {
  if (!isAdmin(requestingUser.phone_number)) {
    await sendReply(`Sorry, only admins can add users.`);
    return;
  }

  const existing = userQueries.findByPhone(phoneNumber);
  if (existing) {
    await sendReply(`${phoneNumber} is already registered as "${existing.display_name}".`);
    return;
  }

  const user = userQueries.create({ phoneNumber, displayName });
  await sendReply(`Added *${displayName}* (${phoneNumber}) to the vault.`);
}

/**
 * Admin: set aliases for a user.
 * Format: "Set aliases for Mom: mama, amma, mother"
 */
async function handleSetAliases(sendReply, requestingUser, targetUser, aliasesText) {
  if (!isAdmin(requestingUser.phone_number)) {
    await sendReply(`Sorry, only admins can set aliases.`);
    return;
  }

  const aliases = aliasesText.split(/[,;]+/).map(a => a.trim().toLowerCase()).filter(Boolean);
  userQueries.updateAliases(targetUser.id, aliases);
  await sendReply(`Updated aliases for *${targetUser.display_name}*: ${aliases.join(', ')}`);
}

module.exports = { handleHelp, handleAddUser, handleSetAliases };
