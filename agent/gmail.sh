#!/bin/sh
# Read-only Gmail MCP server. See GMAIL.md for the one-time Google OAuth setup.
set -eu
umask 077
config="$HOME/.config/contextcon/gmail"
if [ ! -r "$config/client_secret.json" ]; then
  echo "Set up Gmail first. See agent/GMAIL.md for the Google Desktop OAuth client." >&2
  exit 1
fi
cd "$config"
exec env -i HOME="$HOME" PATH="/opt/homebrew/bin:$PATH" \
  ${UV_CACHE_DIR:+UV_CACHE_DIR="$UV_CACHE_DIR"} \
  GOOGLE_CLIENT_SECRET_PATH="$config/client_secret.json" \
  WORKSPACE_MCP_CREDENTIALS_DIR="$config/tokens" \
  WORKSPACE_MCP_HOST=127.0.0.1 \
  uvx workspace-mcp@2.10.2 --transport stdio --tools gmail --tool-tier core --read-only
