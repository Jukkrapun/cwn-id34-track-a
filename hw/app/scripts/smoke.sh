#!/usr/bin/env bash
# Destructive to test data only. Run against the local roadcount34 mock stack.
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose -p roadcount34)
"${compose[@]}" exec -T web node -e '
  if (process.env.AI_MODE !== "mock" || process.env.ENABLE_TEST_API !== "1" ||
      process.env.BUG_MODE !== "0" || process.env.AI_BASE_URL !== "http://nginx:8080") {
    console.error("Expected the default local mock/test configuration");
    process.exit(1);
  }'
"${compose[@]}" exec -T nginx nginx -t
"${compose[@]}" exec -T web node -e '
  fetch("http://nginx:8080/v1/detect", {method:"POST"})
    .then(r => { if (r.status !== 401) process.exit(1); console.log("PASS NGINX rejects missing key (401)"); })
    .catch(() => process.exit(1));'
exec python3 -u scripts/smoke.py
