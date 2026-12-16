#!/usr/bin/env bash
# 앱 화면 흐름 시험(Maestro)을 돌린다. CI(app-e2e.yml)와 로컬이 같은 스크립트를 쓴다.
#
# 전제(README.md): 에뮬레이터에 시험 빌드(패키지 com.shadowfit.e2e)가 깔려 있고, Metro 와 백엔드가 떠 있다.
# 계정은 실행마다 새로 만든다 — 같은 이메일로 두 번 가입하면 서버가 409 로 막는다.
set -euo pipefail
cd "$(dirname "$0")"

stamp="$(date +%s)$RANDOM"
E2E_USERNAME="${E2E_USERNAME:-e2e${stamp}}"
E2E_EMAIL="${E2E_EMAIL:-e2e${stamp}@shadowfit.test}"
E2E_PASSWORD="${E2E_PASSWORD:-e2e-pass-${stamp}}"
OUT_DIR="${MAESTRO_OUT_DIR:-./out}"
mkdir -p "$OUT_DIR"

echo "[maestro] 시험 계정: ${E2E_EMAIL}"
maestro test \
  -e E2E_USERNAME="$E2E_USERNAME" \
  -e E2E_EMAIL="$E2E_EMAIL" \
  -e E2E_PASSWORD="$E2E_PASSWORD" \
  --format junit --output "$OUT_DIR/report.xml" \
  --test-output-dir "$OUT_DIR" \
  "$@" \
  .
