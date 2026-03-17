#!/bin/bash
# WhatsApp Document Vault - Raspberry Pi Setup Script
# Run once on a fresh Raspberry Pi OS Lite (64-bit) install.
# Usage: bash scripts/setup.sh

set -e

APP_DIR="/home/pi/whatsapp-vault"
SERVICE_NAME="whatsapp-vault"

echo "=== WhatsApp Document Vault Setup ==="
echo ""

# 1. Install Node.js 20 LTS
echo ">>> Installing Node.js 20..."
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. Install system dependencies
echo ">>> Installing system dependencies..."
sudo apt-get install -y git sqlite3

# 3. Install npm dependencies
echo ">>> Installing npm packages (this may take a while on Pi)..."
npm ci --production

# 4. Create required directories
echo ">>> Creating directories..."
mkdir -p storage db logs auth/baileys_auth
chmod 700 storage db auth

# 5. Set up .env if not present
if [ ! -f .env ]; then
  echo ""
  echo ">>> Creating .env file..."
  cp .env.example .env

  # Generate encryption salt automatically
  SALT=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  sed -i "s/your-hex-salt-here/$SALT/" .env

  echo ""
  echo "!!! ACTION REQUIRED !!!"
  echo "Edit .env and fill in:"
  echo "  1. CLAUDE_API_KEY   — get from https://console.anthropic.com"
  echo "  2. ENCRYPTION_PASSPHRASE — a long random passphrase (keep this VERY safe!)"
  echo "  3. ADMIN_PHONES     — your WhatsApp number in E.164 format (e.g. +919876543210)"
  echo ""
  echo "A random ENCRYPTION_SALT has been generated for you."
  echo "NEVER change the salt after you start storing documents!"
  echo ""
  read -p "Press Enter after you've edited .env to continue..."
fi

# 6. Run migrations
echo ">>> Running database migrations..."
node scripts/migrate.js

# 7. Install systemd service
echo ">>> Installing systemd service..."
sudo cp systemd/whatsapp-vault.service /etc/systemd/system/
# Update the working directory path in the service file
sudo sed -i "s|/home/pi/whatsapp-vault|$APP_DIR|g" /etc/systemd/system/whatsapp-vault.service
sudo systemctl daemon-reload
sudo systemctl enable $SERVICE_NAME

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "  1. Run 'node src/index.js' to start the bot and scan the QR code"
echo "  2. Open WhatsApp on your dedicated bot number's phone"
echo "  3. Go to Settings → Linked Devices → Link a Device → Scan QR"
echo "  4. After successful pairing, press Ctrl+C"
echo "  5. Run 'sudo systemctl start whatsapp-vault' to start as a service"
echo "  6. Run 'sudo journalctl -fu whatsapp-vault' to monitor logs"
echo ""
