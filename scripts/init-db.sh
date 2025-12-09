#!/usr/bin/env bash
set -euo pipefail

# Small helper to load DB vars from .env and import src/database/schema.sql into MySQL
# Usage: bash ./scripts/init-db.sh

ENV_FILE=".env"
SQL_FILE="src/database/schema.sql"

if [ ! -f "$ENV_FILE" ]; then
  echo "Error: $ENV_FILE not found in project root"
  exit 1
fi

if [ ! -f "$SQL_FILE" ]; then
  echo "Error: $SQL_FILE not found"
  exit 1
fi

# Helper to read an env var from .env (ignores commented lines)
get_env() {
  local key="$1"
  local val first last len
  # read last matching line (ignore commented lines)
  val=$(grep -E "^\s*${key}=" "$ENV_FILE" | tail -n1 | sed -E "s/^\s*${key}=//") || true
  # remove CR characters
  val=${val//$'\r'/}
  # trim leading/trailing whitespace
  val=$(echo "$val" | sed -E 's/^\s+|\s+$//g')
  # get length and first/last char safely
  len=${#val}
  if [ "$len" -ge 2 ]; then
    first=${val:0:1}
    last=${val:$(($len-1)):1}
    if [ "$first" = '"' ] && [ "$last" = '"' ]; then
      val=${val:1:$(($len-2))}
    elif [ "$first" = "'" ] && [ "$last" = "'" ]; then
      val=${val:1:$(($len-2))}
    fi
  fi
  echo "$val"
}

DB_HOST=$(get_env DB_HOST)
DB_PORT=$(get_env DB_PORT)
DB_USER=$(get_env DB_USER)
DB_PASSWORD=$(get_env DB_PASSWORD)
DB_DATABASE=$(get_env DB_DATABASE)

# Fallbacks
DB_HOST=${DB_HOST:-localhost}
DB_PORT=${DB_PORT:-3306}
DB_USER=${DB_USER:-root}
DB_DATABASE=${DB_DATABASE:-peoplehub_hr}

echo "Using DB host=$DB_HOST port=$DB_PORT user=$DB_USER database=$DB_DATABASE"

if ! command -v mysql >/dev/null 2>&1; then
  echo "Error: mysql client not found in PATH. Install MySQL client or add it to PATH." >&2
  exit 1
fi

# Prepare mysql args. If a password is provided, create a temporary defaults file
# so the password is not visible on the command line (avoids warning and exposure).
DEFAULTS_FILE=""
if [ -n "$DB_PASSWORD" ]; then
  DEFAULTS_FILE=$(mktemp)
  chmod 600 "$DEFAULTS_FILE"
  cat > "$DEFAULTS_FILE" <<EOF
[client]
password=${DB_PASSWORD}
EOF
fi

MYSQL_ARGS=()
if [ -n "$DEFAULTS_FILE" ]; then
  MYSQL_ARGS+=("--defaults-extra-file=$DEFAULTS_FILE")
fi
MYSQL_ARGS+=("-h" "$DB_HOST" "-P" "$DB_PORT" "-u" "$DB_USER")

echo "Importing $SQL_FILE ..."
if mysql "${MYSQL_ARGS[@]}" < "$SQL_FILE"; then
  echo "Import completed."
else
  echo "Import failed." >&2
  # cleanup
  [ -n "$DEFAULTS_FILE" ] && rm -f "$DEFAULTS_FILE"
  exit 1
fi

# cleanup
[ -n "$DEFAULTS_FILE" ] && rm -f "$DEFAULTS_FILE"

echo "Done."
