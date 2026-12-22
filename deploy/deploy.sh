#!/usr/bin/env bash
# Đưa NovaChat trên máy chủ lên một commit. Chạy TRÊN MÁY CHỦ, bằng người dùng deploy:
#
#   /opt/novachat/deploy.sh <mã commit 40 ký tự>
#
# GitHub gọi nó sau mỗi lần merge vào main, qua SSH với một khoá CHỈ chạy được
# script này (`command=` trong authorized_keys, xem docs/deploy-lan-dau.md). Lộ
# khoá đó thì kẻ có nó cũng chỉ chọn được commit nào của main sẽ chạy.
#
# Vì sao an toàn khi chỉ nhận một mã commit:
#   1. Image phải có sẵn trên GHCR. Chỉ CI đẩy image lên, và chỉ cho commit đã
#      vào main và qua hết test. Mã commit của nhánh lạ thì không có image.
#   2. Cấu hình (compose, Nginx) tải từ GitHub ĐÚNG commit đó, sau bước 1. Nên
#      không ai gửi kèm được một tệp compose của riêng họ.
#
# Hỏng ở bất kỳ bước nào thì quay về bản đang chạy trước đó, cả image lẫn cấu hình.
set -euo pipefail

REPO=duc150905/NovachatAI
IMAGE=ghcr.io/duc150905/novachatai
APP_DIR="${APP_DIR:-/opt/novachat}"

die() { printf 'LỖI: %s\n' "$*" >&2; exit 1; }

# Gọi qua SSH với `command=` thì đối số nằm trong SSH_ORIGINAL_COMMAND.
sha="${1:-${SSH_ORIGINAL_COMMAND:-}}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "cần đúng một mã commit đầy đủ 40 ký tự"

cd "$APP_DIR"
[ -f .env.production ] || die "chưa có $APP_DIR/.env.production"

# Hai lần merge sát nhau thì lượt sau đợi lượt trước, không chạy chồng lên nhau.
exec 9>.deploy.lock
flock -w 600 9 || die "lượt deploy trước chạy quá 10 phút"

echo "==> Tải image $sha"
docker pull -q "$IMAGE:$sha" >/dev/null || die "GHCR không có image cho commit này"

echo "==> Tải cấu hình của đúng commit đó"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# CONFIG_URL chỉ để diễn tập (trỏ vào một tệp nén dựng sẵn). Gọi qua SSH thì
# không đặt được biến này: sshd mặc định không nhận biến môi trường từ máy gọi
# (ngoài LANG, LC_*), và PermitUserEnvironment để tắt.
curl -fsSL --retry 3 -o "$tmp/src.tar.gz" "${CONFIG_URL:-https://codeload.github.com/$REPO/tar.gz/$sha}"
mkdir "$tmp/cfg"
tar -xzf "$tmp/src.tar.gz" -C "$tmp/cfg" --strip-components=2 --wildcards \
  '*/deploy/compose.prod.yml' '*/deploy/nginx/*'
# Commit cũ hơn bản có script này thì không có deploy.sh: vẫn chạy được, chỉ
# không tự cập nhật script.
tar -xzf "$tmp/src.tar.gz" -C "$tmp/cfg" --strip-components=2 --wildcards '*/deploy/deploy.sh' 2>/dev/null || true

# Bản đang chạy và bản trước đó nằm trong `.env`. Compose tự đọc tệp này, nên gõ
# tay `docker compose -f compose.prod.yml logs` trên máy chủ vẫn chạy mà không
# phải nhớ IMAGE_TAG. (Khoá thật nằm trong .env.production, không phải tệp này.)
current=$(sed -n 's/^IMAGE_TAG=//p' .env 2>/dev/null || true)
older=$(sed -n 's/^PREVIOUS_TAG=//p' .env 2>/dev/null || true)
rm -rf .previous
if [ -n "$current" ]; then
  mkdir .previous
  cp -a compose.prod.yml nginx .previous/
fi

dc() { IMAGE_TAG="$1" docker compose -f compose.prod.yml "${@:2}"; }

# Ghi đè NỘI DUNG lên đúng các tệp đang có, không xoá rồi chép mới. Container
# Nginx gắn từng tệp, từng thư mục theo inode: xoá đi là nó vẫn bám vào bản đã
# xoá, thấy thư mục rỗng ("http.conf: No such file") hoặc cấu hình cũ mãi mãi.
install_config() {
  cp "$1/compose.prod.yml" compose.prod.yml
  mkdir -p nginx
  cp -R "$1/nginx/." nginx/
}

# Cấu hình Nginx gắn vào container dưới dạng tệp, nên đổi tệp thì compose KHÔNG
# tạo lại container và Nginx cứ chạy cấu hình cũ trong bộ nhớ. Phải tự kiểm rồi
# nạp lại. Cấu hình hỏng thì `nginx -t` báo, và Nginx vẫn chạy bản cũ.
reload_nginx() {
  # -g nạp module ACME như lệnh chạy Nginx trong compose; thiếu thì -t không hiểu
  # `acme_issuer`. Nạp lại bằng tín hiệu HUP chứ không bằng `nginx -s reload`:
  # lệnh đó cũng đọc cấu hình, lại không có -g, và báo lỗi y như vậy.
  dc "$1" exec -T nginx nginx -q -t -g 'load_module modules/ngx_http_acme_module.so;' &&
    dc "$1" kill -s HUP nginx >/dev/null
}

# Cổng 80 phải chuyển hướng sang HTTPS cho đúng tên miền. Bỏ cả `;` lẫn ký tự
# xuống dòng kiểu Windows khỏi tên miền: dính một trong hai thì Nginx coi là tên
# lạ và cắt kết nối, và bước kiểm này báo hỏng một bản đang chạy tốt.
domain() { awk '$1 == "server_name" { gsub(/[;\r]/, "", $2); print $2; exit }' nginx/https.conf; }
healthy() {
  local code=""
  for _ in $(seq 1 15); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Host: $(domain)" http://127.0.0.1/ || true)
    [ "$code" = 301 ] && return 0
    sleep 2
  done
  echo "Nginx trả $code thay vì 301" >&2
  return 1
}

run() {
  dc "$1" up -d --remove-orphans --wait --wait-timeout 180 && reload_nginx "$1" && healthy
}

install_config "$tmp/cfg"

echo "==> Chạy bản mới"
if run "$sha"; then
  # Deploy lại đúng bản đang chạy thì giữ nguyên "bản trước", không thì mất chỗ quay về.
  [ "$current" = "$sha" ] || older="$current"
  printf 'IMAGE_TAG=%s\nPREVIOUS_TAG=%s\n' "$sha" "$older" > .env
  # Thay script này bằng bản của commit vừa chạy. `mv` tạo tệp mới thay vì ghi
  # đè: bash đang đọc dở tệp cũ, ghi đè lên nó giữa chừng là chạy ra lệnh rác.
  if [ -f "$tmp/cfg/deploy.sh" ]; then
    install -m 755 "$tmp/cfg/deploy.sh" .deploy.sh.new && mv .deploy.sh.new deploy.sh
  fi
  # Giữ image của bản này và bản trước để còn quay lại; bỏ các bản cũ hơn.
  docker images "$IMAGE" --format '{{.Tag}}' |
    { grep -vx -e "$sha" -e "${older:-none}" || true; } |
    while read -r tag; do docker rmi "$IMAGE:$tag" >/dev/null || true; done
  echo "==> Xong: đang chạy $sha"
  exit 0
fi

echo "==> Bản mới hỏng" >&2
if [ -z "$current" ]; then
  die "chưa có bản nào trước đó để quay lại"
fi
echo "==> Quay lại $current" >&2
install_config .previous
if run "$current"; then
  die "đã quay lại $current, bản $sha không được giữ"
fi
die "quay lại cũng hỏng, cần vào máy xem"
