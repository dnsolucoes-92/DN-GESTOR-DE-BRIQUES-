#!/usr/bin/env bash
# Sobe as Edge Functions (Deno) e um Asaas falso para o E2E de assinatura.
# Requer a stack (stack.sh up) e o Vite E2E (proxy em :5173). Deno: $DENO ou `deno` no PATH.
# Uso: tests/e2e/functions.sh up | down
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DENO="${DENO:-deno}"
LOGS="${E2E_LOGS:-/tmp/briques-e2e}"
SECRET="e2e-local-jwt-secret-with-at-least-32-chars"
mkdir -p "$LOGS"

jwt() { node -e '
const c=require("node:crypto");const b=(o)=>Buffer.from(JSON.stringify(o)).toString("base64url");
const u=b({alg:"HS256",typ:"JWT"})+"."+b({role:process.argv[1],iss:"e2e",exp:4102444800});
console.log(u+"."+c.createHmac("sha256",process.argv[2]).update(u).digest("base64url"))' "$1" "$SECRET"; }

down() {
  pkill -f "tests/e2e/fake-asaas.mjs" 2>/dev/null || true
  pkill -f "supabase/functions/billing/index.ts" 2>/dev/null || true
  pkill -f "supabase/functions/asaas-webhook/index.ts" 2>/dev/null || true
}

up() {
  down
  export SUPABASE_URL=http://localhost:5173
  export SUPABASE_ANON_KEY="$(jwt anon)" SUPABASE_SERVICE_ROLE_KEY="$(jwt service_role)"
  export ASAAS_API_KEY=e2e-asaas-key ASAAS_API_URL=http://127.0.0.1:8003/v3
  export ASAAS_WEBHOOK_TOKEN=e2e-webhook-token-0123456789abcdef
  nohup node "$ROOT/tests/e2e/fake-asaas.mjs" > "$LOGS/fake-asaas.log" 2>&1 &
  DENO_SERVE_ADDRESS=tcp:127.0.0.1:8001 nohup "$DENO" run --allow-net --allow-env "$ROOT/supabase/functions/billing/index.ts" > "$LOGS/fn-billing.log" 2>&1 &
  DENO_SERVE_ADDRESS=tcp:127.0.0.1:8002 nohup "$DENO" run --allow-net --allow-env "$ROOT/supabase/functions/asaas-webhook/index.ts" > "$LOGS/fn-webhook.log" 2>&1 &
  for i in $(seq 1 60); do
    if curl -s -o /dev/null 127.0.0.1:8001 && curl -s -o /dev/null 127.0.0.1:8002 && curl -sf 127.0.0.1:8003/__state >/dev/null; then echo "functions up"; return 0; fi
    sleep 0.5
  done
  echo "falha ao subir functions; veja $LOGS"; exit 1
}

"${1:-up}"
