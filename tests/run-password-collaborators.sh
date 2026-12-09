#!/usr/bin/env bash
set -euo pipefail

project_dir=$(cd "$(dirname "$0")/.." && pwd)
test_dir=$(mktemp -d /tmp/pagescms-plugin-test-XXXXXX)
server_pid=
cleanup() {
  if [[ -n "$server_pid" ]]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  rm -rf "$test_dir"
}
trap cleanup EXIT

if curl -sS --max-time 1 http://localhost:3000/api/health >/dev/null 2>&1; then
  echo 'Port 3000 is already in use; stop the existing server before running this test.' >&2
  exit 1
fi
cp "$project_dir"/{package.json,package-lock.json,pagescms.config.ts,wrangler.jsonc} "$test_dir/"
cp -r "$project_dir/plugins" "$test_dir/"
ln -s "$project_dir/node_modules" "$test_dir/node_modules"
printf 'BETTER_AUTH_SECRET="0123456789abcdef0123456789abcdef0123456789abcdef"\nBETTER_AUTH_URL="http://localhost:3000"\n' > "$test_dir/.env.local"
cd "$test_dir"
npm run migrate -- --local > "$test_dir/migrations.log" 2>&1 || { cat "$test_dir/migrations.log" >&2; exit 1; }
npm run dev > "$test_dir/server.log" 2>&1 &
server_pid=$!
ready=
for _ in $(seq 1 60); do
  if curl -sS --max-time 1 http://localhost:3000/api/health >/dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$server_pid" 2>/dev/null; then cat "$test_dir/server.log" >&2; exit 1; fi
  sleep 1
done
if [[ -z "$ready" ]]; then cat "$test_dir/server.log" >&2; exit 1; fi
python3 "$project_dir/tests/password_collaborators_integration.py"
