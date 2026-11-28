#!/usr/bin/env bash
# Smoke check for the running local stack (docker compose up --build).
# Needs bash and curl, plus docker compose for the loopback port check.
# Prints one PASS or FAIL line per check and exits non-zero if any check
# fails. It never prints the demo password or a token.
#
# Each seeded user is signed in once per run: the API allows 5 sign-in attempts
# per email per minute.
#
# Overrides (all optional): API_URL, BACKOFFICE_URL, ADMIN_URL, SEED_DEMO_PASSWORD,
# HEALTH_TIMEOUT_SECONDS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_URL="${API_URL:-http://localhost:3000}"
# Business calls are versioned. Keep in step with API_V1_BASE_PATH in core.
API_V1="/api/v1"
BACKOFFICE_URL="${BACKOFFICE_URL:-http://localhost:3001}"
ADMIN_URL="${ADMIN_URL:-http://localhost:3002}"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-60}"

# The demo password comes from the environment, else from .env.example.
if [[ -z "${SEED_DEMO_PASSWORD:-}" ]]; then
  SEED_DEMO_PASSWORD="$(sed -n 's/^SEED_DEMO_PASSWORD=//p' "$ROOT/.env.example" | head -n 1)"
fi
if [[ -z "$SEED_DEMO_PASSWORD" ]]; then
  echo "FAIL  SEED_DEMO_PASSWORD is not set and was not found in .env.example"
  exit 1
fi

failures=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; failures=$((failures + 1)); }

# status_of <curl args...>: prints the HTTP status, or 000 when nothing answers.
status_of() {
  curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "$@" 2>/dev/null || true
}

# --- 1. Wait for the API ---------------------------------------------------
deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
healthy=false
while (( SECONDS < deadline )); do
  if [[ "$(status_of "$API_URL/api/health")" == "200" ]]; then
    healthy=true
    break
  fi
  sleep 2
done
if [[ "$healthy" == true ]]; then
  pass "API health: $API_URL/api/health returned 200"
else
  fail "API health: no 200 from $API_URL/api/health within ${HEALTH_TIMEOUT_SECONDS}s"
  echo "Smoke check failed (is the stack running? try: docker compose up --build -d --wait)"
  exit 1
fi

# --- 2. Sign in each seeded user once, check the landing endpoint ----------
# Format: email|console. The role is checked by the landing endpoint's own console.
USERS=(
  "paolo.tan@whitebank.test|backoffice"
  "rina.aquino@whitebank.test|backoffice"
  "ben.castro@whitebank.test|backoffice"
  "marco.bautista@whitebank.test|backoffice"
  "ella.reyes@whitebank.test|backoffice"
  "leo.santiago@whitebank.test|admin"
)

staff_token=""
admin_token=""

for entry in "${USERS[@]}"; do
  email="${entry%%|*}"
  console="${entry##*|}"

  # The password goes in the body only; the response body is kept out of the output.
  body="$(printf '{"email":"%s","password":"%s","console":"%s"}' "$email" "$SEED_DEMO_PASSWORD" "$console")"
  response="$(curl --silent --max-time 10 --write-out $'\n%{http_code}' \
    --header 'Content-Type: application/json' --data "$body" "$API_URL$API_V1/auth/sign-in" 2>/dev/null || true)"
  code="${response##*$'\n'}"
  payload="${response%$'\n'*}"

  token="$(printf '%s' "$payload" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')"
  if [[ "$code" != "200" || -z "$token" ]]; then
    fail "sign-in $email ($console): expected 200 with a session, got HTTP $code"
    continue
  fi
  pass "sign-in $email ($console): 200"

  landing="$(status_of --header "Authorization: Bearer $token" "$API_URL$API_V1/$console/home")"
  if [[ "$landing" == "200" ]]; then
    pass "landing $email: GET $API_V1/$console/home returned 200"
  else
    fail "landing $email: GET $API_V1/$console/home expected 200, got $landing"
  fi

  if [[ "$email" == "paolo.tan@whitebank.test" ]]; then staff_token="$token"; fi
  if [[ "$email" == "leo.santiago@whitebank.test" ]]; then admin_token="$token"; fi
done

# --- 3. Cross-console checks ------------------------------------------------
if [[ -n "$staff_token" ]]; then
  code="$(status_of --header "Authorization: Bearer $staff_token" "$API_URL$API_V1/admin/home")"
  if [[ "$code" == "403" ]]; then
    pass "cross-console: staff token on $API_V1/admin/home returned 403"
  else
    fail "cross-console: staff token on $API_V1/admin/home expected 403, got $code"
  fi
else
  fail "cross-console: no staff token to test $API_V1/admin/home"
fi

if [[ -n "$admin_token" ]]; then
  code="$(status_of --header "Authorization: Bearer $admin_token" "$API_URL$API_V1/backoffice/home")"
  if [[ "$code" == "403" ]]; then
    pass "cross-console: admin token on $API_V1/backoffice/home returned 403"
  else
    fail "cross-console: admin token on $API_V1/backoffice/home expected 403, got $code"
  fi
else
  fail "cross-console: no admin token to test $API_V1/backoffice/home"
fi

# --- 4. Both consoles serve their sign-in page ------------------------------
for pair in "staff console|$BACKOFFICE_URL" "admin console|$ADMIN_URL"; do
  name="${pair%%|*}"
  url="${pair##*|}"
  code="$(status_of "$url/sign-in")"
  if [[ "$code" == "200" ]]; then
    pass "$name: $url/sign-in returned 200"
  else
    fail "$name: $url/sign-in expected 200, got $code"
  fi
done

# --- 5. Published ports are reachable from this machine only ---------------
# Asks Compose for each service's published address; it must be 127.0.0.1.
# This needs docker on the PATH, so a missing answer counts as a failure.
for pair in "postgres|5432" "api|3000" "backoffice|3001" "admin|3002"; do
  service="${pair%%|*}"
  port="${pair##*|}"
  published="$(cd "$ROOT" && docker compose port "$service" "$port" 2>/dev/null || true)"
  if [[ -z "$published" ]]; then
    fail "loopback: $service port $port has no published address (is docker compose available?)"
  elif [[ "$published" == 127.0.0.1:* && "$published" != *$'\n'* ]]; then
    pass "loopback: $service port $port is published on $published"
  else
    fail "loopback: $service port $port is published on a non-loopback address ($published)"
  fi
done

if (( failures > 0 )); then
  echo "Smoke check failed: $failures check(s) did not pass."
  exit 1
fi
echo "Smoke check passed."
