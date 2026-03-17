#!/bin/bash
# Encrypted backup of documents and database to external USB drive.
# Schedule via crontab: 0 2 * * * /home/pi/whatsapp-vault/scripts/backup.sh

set -e

APP_DIR="/home/pi/whatsapp-vault"
BACKUP_DIR="/media/pi/backup/whatsapp-vault-backups"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/vault_backup_$DATE.tar.gz.gpg"
RETENTION_DAYS=30

echo "[$DATE] Starting backup..."

# Check if backup destination is mounted
if [ ! -d "$BACKUP_DIR" ]; then
  mkdir -p "$BACKUP_DIR" 2>/dev/null || {
    echo "Backup directory not accessible: $BACKUP_DIR"
    echo "Is the USB drive mounted?"
    exit 1
  }
fi

# Create encrypted backup
# Note: GPG passphrase is prompted interactively for manual runs.
# For automated cron, either use gpg key-based encryption or pass via:
# echo "your-backup-passphrase" | gpg --batch --yes --passphrase-fd 0 ...
cd "$APP_DIR"
tar -czf - storage/ db/ | gpg --symmetric --cipher-algo AES256 --output "$BACKUP_FILE"

echo "Backup saved to: $BACKUP_FILE"

# Cleanup old backups (keep last N days)
find "$BACKUP_DIR" -name "vault_backup_*.tar.gz.gpg" -mtime +$RETENTION_DAYS -delete
echo "Cleaned up backups older than $RETENTION_DAYS days."

echo "Backup complete."
