#!/usr/bin/env bash
# Chạy thử một image NovaChat vừa build, trước khi tin dùng nó.
#
#   bash deploy/smoke-test.sh <tên image>
#
# Không cần khoá thật nào: chỉ hỏi "app có khởi động và các thư viện nhị phân có
# nạp được không", không gọi tới Supabase hay Gemini.
set -euo pipefail

image="${1:?thiếu tên image}"

cid=$(docker run -d \
  -e DATABASE_URL=postgresql://smoke:smoke@localhost:5432/smoke \
  -e GOOGLE_GENERATIVE_AI_API_KEY=smoke \
  "$image")

cleanup() {
  code=$?
  # Hỏng thì in log của app ra trước khi xoá, không thì chẳng còn gì để xem.
  if [ "$code" -ne 0 ]; then docker logs "$cid" || true; fi
  docker rm -f "$cid" >/dev/null
  exit "$code"
}
trap cleanup EXIT

# Hỏi từ bên trong container, nên không cần mở cổng nào trên máy.
ok=""
for _ in $(seq 1 30); do
  if docker exec "$cid" node -e "fetch('http://127.0.0.1:3000/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    ok=1
    break
  fi
  sleep 1
done
[ -n "$ok" ] || { echo "Trang chủ không trả lời sau 30 lần thử"; exit 1; }
echo "ok  trang chủ trả lời"

docker exec "$cid" node -e "
  const sharp = require('sharp');
  sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
    .png().toBuffer().then(b => { if (!b.length) process.exit(1); });
"
echo "ok  sharp"

docker exec "$cid" node -e "
  const { createCanvas } = require('@napi-rs/canvas');
  if (!createCanvas(8, 8).toBuffer('image/png').length) process.exit(1);
"
echo "ok  @napi-rs/canvas"

# Bản xuất PDF đọc font lúc chạy; thiếu thì mọi lượt xuất PDF trả 500.
docker exec "$cid" node -e "
  if (!require('fs').readdirSync('/app/public/fonts').length) process.exit(1);
"
echo "ok  font"
