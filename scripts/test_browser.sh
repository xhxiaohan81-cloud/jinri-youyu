#!/usr/bin/env bash
# 启动本地网页服务与模拟 AI，然后运行所有浏览器测试。
# 需要端口 8765、8766 空闲，并已执行 npx playwright install chromium。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_PORT="${WEB_PORT:-8765}"
AI_PORT="${AI_PORT:-8766}"

cleanup() {
  [ -n "${WEB_PID:-}" ] && kill "$WEB_PID" 2>/dev/null || true
  [ -n "${AI_PID:-}" ] && kill "$AI_PID" 2>/dev/null || true
}
trap cleanup EXIT

python3 "$ROOT_DIR/scripts/serve_web.py" "$ROOT_DIR" "$WEB_PORT" >/tmp/youyu-web.log 2>&1 &
WEB_PID=$!
python3 "$ROOT_DIR/scripts/mock_ai.py" "$AI_PORT" >/tmp/youyu-ai.log 2>&1 &
AI_PID=$!
sleep 1

APP_URL="http://127.0.0.1:$WEB_PORT" MOCK_AI_URL="http://127.0.0.1:$AI_PORT" \
  node "$ROOT_DIR/tests/browser.test.js"
APP_URL="http://127.0.0.1:$WEB_PORT" MOCK_AI_URL="http://127.0.0.1:$AI_PORT" \
  node "$ROOT_DIR/tests/ai.test.js"
APP_URL="http://127.0.0.1:$WEB_PORT" MOCK_AI_URL="http://127.0.0.1:$AI_PORT" \
  node "$ROOT_DIR/tests/course.test.js"
APP_URL="http://127.0.0.1:$WEB_PORT" MOCK_AI_URL="http://127.0.0.1:$AI_PORT" \
  node "$ROOT_DIR/tests/native.test.js"
APP_URL="http://127.0.0.1:$WEB_PORT" MOCK_AI_URL="http://127.0.0.1:$AI_PORT" \
  node "$ROOT_DIR/tests/interactions.test.js"
