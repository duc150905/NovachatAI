#!/usr/bin/env bash
# Biến một máy Ubuntu trống thành máy sẵn sàng chạy NovaChat.
#
# Đăng nhập vào máy bằng khoá SSH, rồi:
#
#   curl -fsSLO https://raw.githubusercontent.com/duc150905/NovachatAI/main/deploy/setup-server.sh
#   less setup-server.sh          # đọc trước khi chạy bằng quyền root
#   sudo bash setup-server.sh
#
# Chạy lại bao nhiêu lần cũng được: bước nào xong rồi thì giữ nguyên.
#
# Script KHÔNG đụng tới khoá API và không chạy app. Nó chỉ lo phần máy: bản vá,
# Docker, swap, người dùng `deploy`, SSH và tường lửa.
set -euo pipefail

DEPLOY_USER=deploy
APP_DIR=/opt/novachat

step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nLỖI: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "phải chạy bằng sudo"
. /etc/os-release
[ "$ID" = ubuntu ] || die "script này viết cho Ubuntu, máy đang là $ID"

# Người đang chạy sudo. Khoá SSH của họ được chép sang cho `deploy`.
admin="${SUDO_USER:-root}"
admin_keys="$(getent passwd "$admin" | cut -d: -f6)/.ssh/authorized_keys"
# Kiểm tra TRƯỚC khi làm gì: bên dưới sẽ tắt đăng nhập bằng mật khẩu, không có
# khoá nào mà vẫn tắt là tự nhốt mình ở ngoài.
[ -s "$admin_keys" ] || die "không thấy khoá SSH nào ở $admin_keys. Đăng nhập được bằng khoá rồi hãy chạy lại."

export DEBIAN_FRONTEND=noninteractive
# Máy vừa bật thường đang tự cập nhật và giữ khoá apt; chờ thay vì báo lỗi.
# Lỗi vẫn hiện ra, chỉ bỏ hàng trăm dòng tiến độ.
apt_get() { apt-get -o DPkg::Lock::Timeout=300 -qq -y "$@" >/dev/null; }

step "Cập nhật hệ điều hành"
apt_get update
apt_get upgrade
apt_get install ca-certificates curl unattended-upgrades

step "Bật tự vá lỗi bảo mật"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
# Bản vá nhân Linux chỉ có tác dụng sau khi khởi động lại. Chỉ khởi động lại khi
# cần, lúc 20:00 UTC (3 giờ sáng Việt Nam); container tự chạy lại sau đó.
cat > /etc/apt/apt.conf.d/52novachat-reboot <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "20:00";
EOF

step "Cài Docker"
if ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt_get update
  apt_get install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker >/dev/null 2>&1
docker --version

step "Bộ nhớ tạm (swap)"
# Máy 2 GB mà hết RAM thì Linux giết ngẫu nhiên một chương trình, thường là app.
# Swap chậm nhưng giữ cho nó sống qua lúc cao điểm.
ram_mb=$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
if [ "$ram_mb" -lt 4096 ] && [ -z "$(swapon --show --noheadings)" ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "đã thêm 2 GB"
else
  echo "không cần (RAM ${ram_mb} MB, hoặc đã có swap)"
fi

step "Người dùng $DEPLOY_USER"
# Không có mật khẩu và không có sudo. Nhưng nhóm `docker` gần ngang quyền root (chạy
# được container gắn cả ổ đĩa vào), nên khoá SSH của nó phải giữ như khoá root.
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
deploy_ssh="/home/$DEPLOY_USER/.ssh"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$deploy_ssh"
# Chỉ chép lần đầu: sau này tệp này còn có khoá của GitHub, đừng ghi đè mất.
[ -s "$deploy_ssh/authorized_keys" ] ||
  install -m 600 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$admin_keys" "$deploy_ssh/authorized_keys"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"

step "SSH chỉ nhận khoá, không nhận mật khẩu"
# Tên bắt đầu bằng 00 vì sshd lấy giá trị ĐẦU TIÊN nó đọc được, mà nhà cung cấp máy
# hay để sẵn 50-cloud-init.conf với PasswordAuthentication yes.
cat > /etc/ssh/sshd_config.d/00-novachat.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
# Ubuntu mới chỉ bật sshd khi có người kết nối, và thư mục này chỉ có lúc nó đang
# chạy. Thiếu thư mục thì `sshd -t` báo lỗi dù cấu hình đúng.
install -d -m 755 /run/sshd
if ! sshd -t; then
  rm /etc/ssh/sshd_config.d/00-novachat.conf
  die "cấu hình SSH không hợp lệ, đã bỏ phần vừa thêm"
fi
systemctl try-reload-or-restart ssh

step "Tường lửa"
# Lớp chặn CHÍNH là tường lửa của nhà cung cấp (Security Group của AWS, Security List
# của Oracle): cổng do Docker mở đi vòng qua ufw. ufw ở đây chặn những thứ chạy
# thẳng trên máy, lỡ sau này cài thêm gì mà nó tự mở cổng.
if [ -s /etc/iptables/rules.v4 ]; then
  # Ubuntu của Oracle có sẵn bộ luật riêng, Oracle dặn đừng dùng ufw chồng lên.
  echo "máy có sẵn luật iptables của nhà cung cấp, giữ nguyên, không bật ufw"
else
  apt_get install ufw
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  # Mở SSH TRƯỚC khi bật, không thì tự cắt kết nối của mình.
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  ufw status
fi

step "Xong"
cat <<EOF
Thử NGAY ở một cửa sổ khác, trước khi đóng cửa sổ này:

  ssh $DEPLOY_USER@<IP máy>

Vào được thì app sẽ nằm ở $APP_DIR.
EOF
if [ -f /var/run/reboot-required ]; then
  echo "Có bản vá cần khởi động lại: sudo reboot"
fi
