'use strict';

const docQueries = require('../db/queries/documents');
const userQueries = require('../db/queries/users');
const { log, ACTIONS } = require('../db/queries/auditLog');
const { isAdmin } = require('../auth/permissions');

function formatAge(unixTs) {
  const diffSec = Math.floor(Date.now() / 1000) - unixTs;
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hours ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} days ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / (86400 * 7))} weeks ago`;
  return new Date(unixTs * 1000).toLocaleDateString('en-IN');
}

function formatExpiry(expiryUnix) {
  if (!expiryUnix) return '';
  const now = Math.floor(Date.now() / 1000);
  const expDate = new Date(expiryUnix * 1000).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  if (expiryUnix < now) return ` *(expired ${expDate})*`;
  const daysLeft = Math.floor((expiryUnix - now) / 86400);
  if (daysLeft < 90) return ` *(expires ${expDate} — ${daysLeft} days left)*`;
  return ` (expires ${expDate})`;
}

/**
 * List documents for a specific user.
 */
async function handleList(sendReply, requestingUser, targetUser) {
  const docs = docQueries.findByOwner(targetUser.id);

  log({
    actorUserId: requestingUser.id,
    action: ACTIONS.LIST,
    targetUserId: targetUser.id,
  });

  const ownerText = targetUser.id === requestingUser.id
    ? 'your'
    : `${targetUser.display_name}'s`;

  if (docs.length === 0) {
    await sendReply(
      `No documents stored yet for ${ownerText === 'your' ? 'you' : targetUser.display_name}.\n\n` +
      `To store a document, send me a photo or PDF and I'll save it for you.`
    );
    return;
  }

  const lines = docs.map((d, i) => {
    return `${i + 1}. *${d.doc_label}* — saved ${formatAge(d.created_at)}${formatExpiry(d.expiry_date)}`;
  }).join('\n');

  await sendReply(
    `Documents for ${ownerText === 'your' ? 'you' : targetUser.display_name} (${docs.length} total):\n\n${lines}\n\n` +
    `Say "Send my [document name]" to retrieve any document.`
  );
}

/**
 * Admin-only: list all users and their document counts.
 */
async function handleAdminListAll(sendReply, requestingUser) {
  if (!isAdmin(requestingUser.phone_number)) {
    await sendReply(`Sorry, you don't have permission to list all users.`);
    return;
  }

  const users = userQueries.findAll();
  if (users.length === 0) {
    await sendReply('No users registered yet.');
    return;
  }

  const lines = users.map(u => {
    const count = docQueries.countByOwner(u.id);
    const role = u.role === 'admin' ? ' (admin)' : '';
    return `• *${u.display_name}*${role} — ${count} document${count !== 1 ? 's' : ''}`;
  }).join('\n');

  await sendReply(`All users in the vault:\n\n${lines}`);
}

module.exports = { handleList, handleAdminListAll };
