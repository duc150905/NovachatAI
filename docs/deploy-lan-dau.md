# Deploy lần đầu

Danh sách việc để đưa NovaChat lên máy chủ thật, theo đúng thứ tự. Làm xong một lần
thì từ đó mỗi lần merge vào `main` là app tự lên bản mới.

**Sau khi xong, mọi thứ chạy như sau:**

1. Merge một PR vào `main`.
2. GitHub chạy test, build image rồi đẩy lên `ghcr.io/duc150905/novachatai:<mã commit>`.
3. Job `deploy` trong `.github/workflows/ci.yml` SSH vào máy chủ bằng một khoá chỉ chạy
   được đúng một lệnh: `/opt/novachat/deploy.sh <mã commit>`.
4. `deploy/deploy.sh` tải image đó, tải `compose.prod.yml` và thư mục `nginx/` của đúng
   commit đó, chạy bản mới rồi kiểm tra Nginx. Hỏng thì tự quay về bản đang chạy trước.

Đã diễn tập trên một máy Ubuntu 24.04 giả lập (22/12/2026): deploy bình thường, cấu hình
Nginx hỏng (tự quay về bản trước, app vẫn chạy), commit không có image, đối số lạ, hai lượt
cùng lúc, và khoá của GitHub bị dùng để chạy lệnh khác (bị từ chối).

---

## 1. Tạo máy chủ

- **Ubuntu 24.04**, ít nhất 1 GB RAM (script tự thêm swap 2 GB khi RAM dưới 4 GB).
- **Vùng Singapore** (AWS: `ap-southeast-1`), cùng chỗ với database Supabase. Khác vùng
  thì mỗi câu truy vấn phải đi xa hơn.
- **Khoá SSH**: tạo khi tạo máy và giữ tệp khoá cẩn thận. Script ở bước 2 tắt đăng nhập
  bằng mật khẩu.
- **Tường lửa của nhà cung cấp** (AWS: Security Group, Oracle: Security List). Đây mới là
  cổng chặn thật, vì ufw không chặn được cổng mà Docker mở:
  - 22 (SSH)
  - 80 (HTTP: Let's Encrypt cần cổng này để cấp chứng chỉ, đừng đóng)
  - 443 (HTTPS)
- **IP cố định** (AWS: Elastic IP, Oracle: Reserved Public IP). Không có thì IP đổi mỗi
  lần tắt rồi bật máy, và tên miền trỏ vào chỗ trống.

## 2. Cài máy

Đăng nhập bằng khoá SSH rồi chạy (cách làm chi tiết nằm ở đầu `deploy/setup-server.sh`):

```bash
curl -fsSLO https://raw.githubusercontent.com/duc150905/NovachatAI/main/deploy/setup-server.sh
sudo bash setup-server.sh
```

Script tạo người dùng `deploy` (dùng chung khoá SSH của bạn) và thư mục `/opt/novachat`.

**Trước khi đóng cửa sổ SSH đang mở**, mở một cửa sổ mới và thử `ssh deploy@<IP>`. Vào
được thì mới đóng cửa sổ cũ.

## 3. Trỏ tên miền

Trong Cloudflare → `novachat-ai.tech` → DNS, thêm bản ghi:

| Type | Name | Content | Proxy status |
|---|---|---|---|
| A | `@` | IP của máy chủ | **DNS only** (đám mây xám) |

Phải để xám. Bật cam (Proxied) thì mọi người dùng đều đến từ IP của Cloudflare và chung
một giới hạn số lượt, xem AGENTS.md.

Kiểm tra: `nslookup novachat-ai.tech 1.1.1.1` ra đúng IP máy chủ.

## 4. Cấu hình Supabase

Vào Supabase Dashboard → Authentication:

- **URL Configuration → Site URL**: `https://novachat-ai.tech`. Supabase chỉ chấp nhận đúng
  địa chỉ này khi chuyển người dùng về sau khi đăng nhập Google hoặc bấm link trong email.
  - **Hệ quả**: từ đó đăng nhập Google trên `localhost:3000` không xong nữa. Muốn thử ở máy
    mình thì tạm đổi lại `http://localhost:3000`, thử xong nhớ đổi về.
- **URL Configuration → Redirect URLs**: thêm `https://novachat-ai.tech/**`.
- **Rate Limits**: nâng "sign-ups and sign-ins". Supabase đếm theo IP của bên gọi, mà bên
  gọi là máy chủ của app, nên cả app chung một giới hạn (mặc định 30 lượt mỗi 5 phút).
  App đã có giới hạn riêng cho từng IP và từng email (`src/lib/auth-attempt-gate.ts`), nên
  nâng giới hạn của Supabase lên không mở toang cửa.
- **Emails → Templates**: hai mẫu dưới đây phải dùng `token_hash`, để mở link ở máy nào cũng
  được. Mỗi mẫu chỉ đổi phần `href`, chữ giữ nguyên. Chỉ đổi khi app đang chạy đã có route
  `/auth/confirm`, nếu không link trong thư sẽ hỏng.
  - **Confirm sign up**:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - **Reset password**:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

  Link lấy địa chỉ từ **Site URL**, nên Site URL sai là link trong thư sai theo.

Không cần sửa gì bên Google Cloud: Google trả người dùng về Supabase, không về app.

### Bật CAPTCHA

Phải làm **đúng thứ tự**. Bật ở Supabase là mọi nơi đang dùng project này đều bị đòi mã ngay,
kể cả `localhost`. Nơi nào chưa có site key thì không đăng nhập bằng mật khẩu được.

1. **Cloudflare Dashboard → Turnstile → Add widget**. Chế độ **Managed**. Hostname thêm đủ
   `novachat-ai.tech` và `localhost`. Tạo xong có hai khoá: **Site Key** (công khai) và
   **Secret Key** (bí mật).
2. **Đặt Site Key ở mọi nơi build app**, với tên `NEXT_PUBLIC_TURNSTILE_SITE_KEY`:
   - Máy mình: thêm vào `.env.local`, rồi chạy lại dev server.
   - GitHub: **Settings → Secrets and variables → Actions → Variables**. Khoá nằm trong image,
     nên phải có image mới và deploy lại.
3. **Mở trang đăng nhập ở từng nơi**, tới bước mật khẩu, thấy ô Cloudflare hiện dấu tích.
4. **Supabase → Authentication → Bot and Abuse Protection → Enable CAPTCHA protection**: chọn Turnstile,
   dán Secret Key, lưu. Secret Key chỉ nằm ở đây, không vào `.env` hay GitHub.
5. **Giữ nguyên trang Supabase đó**, mở cửa sổ ẩn danh rồi thử đăng nhập. Không được thì tắt công
   tắc vừa bật, mọi thứ trở lại như cũ.

Đăng nhập Google không đi qua CAPTCHA. Muốn bỏ CAPTCHA thì tắt ở Supabase **trước**, gỡ site key sau.

## 5. Tạo tệp khoá trên máy chủ

Đăng nhập bằng `ssh deploy@<IP>`, rồi:

```bash
cd /opt/novachat
nano .env.production
```

Dán vào, lấy giá trị từ `.env.local` trên máy bạn:

```
DATABASE_URL=...
GOOGLE_GENERATIVE_AI_API_KEY=...
TAVILY_API_KEY=...
OLLAMA_BASE_URL=...
OLLAMA_API_KEY=...
RATE_LIMIT_OWNER_USER_ID=...
```

Lưu bằng Ctrl+O, Enter, rồi thoát bằng Ctrl+X. Sau đó chạy `chmod 600 .env.production`
để chỉ `deploy` đọc được tệp này.

**Không** chép vào đây:

- `SUPABASE_SERVICE_ROLE_KEY`: bỏ qua mọi RLS, và app không cần nó.
- `NODE_TLS_REJECT_UNAUTHORIZED`: chỉ dùng để chữa phần mềm diệt virus trên máy bạn, vào
  máy chủ là tắt kiểm tra chứng chỉ.
- `RESEND_API_KEY`: chỉ Supabase dùng, và nó đã nằm trong dashboard.
- Các biến `NEXT_PUBLIC_*`: đã nằm sẵn trong image lúc build. Đặt ở đây cũng không có tác dụng.

Đừng sửa tay tệp `.env` cạnh nó: `deploy.sh` dùng tệp đó để ghi bản đang chạy và bản trước.

## 6. Deploy lần đầu bằng tay

Vẫn trong phiên `ssh deploy@<IP>`:

```bash
curl -fsSL -o /opt/novachat/deploy.sh https://raw.githubusercontent.com/duc150905/NovachatAI/main/deploy/deploy.sh
chmod 755 /opt/novachat/deploy.sh
```

Lấy mã commit mới nhất của `main`: trên GitHub, mở trang **Commits** rồi bấm nút copy cạnh
commit trên cùng. Mã phải đủ 40 ký tự, nên đừng gõ tay bản 7 ký tự.

```bash
/opt/novachat/deploy.sh <mã commit 40 ký tự>
```

Thành công thì dòng cuối là `==> Xong: đang chạy …`. Mở `https://novachat-ai.tech`: lần
đầu Nginx xin chứng chỉ mất vài giây. Chưa có ngay thì đợi một phút rồi tải lại.

## 7. Bật tự deploy khi merge

**a. Tạo một khoá riêng cho GitHub**, trên máy bạn (PowerShell):

```powershell
ssh-keygen -t ed25519 -N '""' -C github-deploy -f github-deploy
```

Lệnh tạo hai tệp: `github-deploy` (khoá bí mật) và `github-deploy.pub` (khoá công khai).

**b. Cho khoá đó vào máy chủ, nhưng chỉ được chạy deploy.sh.** Mở `github-deploy.pub`,
copy cả dòng. Trên máy chủ (`ssh deploy@<IP>`), chạy `nano ~/.ssh/authorized_keys` và
thêm MỘT dòng mới ở cuối:

```
restrict,command="/opt/novachat/deploy.sh" ssh-ed25519 AAAA...phần còn lại... github-deploy
```

`command=` nghĩa là dùng khoá này thì gửi lệnh gì cũng chỉ chạy được deploy.sh, với thứ
được gửi làm mã commit. `restrict` cấm mở shell và chuyển tiếp cổng. Lộ khoá này thì kẻ có
nó cũng chỉ chọn được commit nào của `main` sẽ chạy.

Thử từ máy bạn:

```powershell
ssh -i github-deploy deploy@<IP> <mã commit 40 ký tự>
```

Phải thấy deploy chạy như ở bước 6. Thêm một bài thử: `ssh -i github-deploy deploy@<IP> ls`
phải bị từ chối với `LỖI: cần đúng một mã commit…`.

**c. Lấy vân tay máy chủ**, để GitHub nhận ra máy thật và từ chối máy giả:

```powershell
ssh-keyscan -t ed25519 <IP> > known-hosts.txt
ssh-keygen -lf known-hosts.txt
```

Lệnh thứ hai in ra một chuỗi `SHA256:…`. Trên máy chủ, chạy
`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`: hai chuỗi phải giống hệt nhau. Giống
thì nội dung `known-hosts.txt` (một dòng bắt đầu bằng IP) là thứ cần cho bước d.

**d. Đưa vào GitHub.** Repo → Settings:

- **Environments → New environment** tên `production`:
  - Deployment branches and tags: **Selected branches** → thêm `main`.
  - Environment secrets → **Add secret**: tên `DEPLOY_SSH_KEY`, giá trị là toàn bộ nội dung
    tệp `github-deploy` (khoá BÍ MẬT, kể cả dòng `-----BEGIN` và `-----END`).
- **Secrets and variables → Actions → tab Variables → New repository variable** (biến của
  repo, không phải của environment: job đọc `DEPLOY_HOST` trước khi vào environment):
  - `DEPLOY_HOST`: IP máy chủ
  - `DEPLOY_KNOWN_HOSTS`: nội dung `known-hosts.txt` ở bước c

Xong thì xoá `github-deploy`, `github-deploy.pub` và `known-hosts.txt` trên máy bạn: GitHub đã giữ bản cần dùng, cần thì
tạo cặp khoá mới.

**e. Thử thật**: merge một PR nhỏ. Trong tab Actions, lượt chạy của `main` có thêm job
**deploy** sau job image.

Repo đang công khai, nên ai cũng đọc được log của Actions. Script không in khoá nào ra
log, đừng thêm lệnh in.

---

## Khi cần

**Quay về bản trước.** Trên máy chủ, `cat /opt/novachat/.env` cho thấy `IMAGE_TAG` (bản
đang chạy) và `PREVIOUS_TAG` (bản trước). Chạy:

```bash
/opt/novachat/deploy.sh <PREVIOUS_TAG>
```

Cách khác, không cần SSH: tab Actions → mở lượt chạy của commit muốn quay về → **Re-run
jobs** → chỉ chọn job deploy. Lần merge sau sẽ lại đưa lên bản mới nhất.

**Xem log app:**

```bash
cd /opt/novachat
docker compose -f compose.prod.yml ps
docker compose -f compose.prod.yml logs -f --tail 100 web
```

Lỗi app ghi vào database cũng xem được ở trang `/chat/errors` (chỉ chủ app vào được).

**Lúc deploy.** Container web được thay, nên câu trả lời đang chạy chữ bị cắt và trong vài
giây trang báo lỗi. Merge vào lúc không ai đang chat.

**Kiểm tra sau lần deploy đầu:**

- [ ] `http://novachat-ai.tech` tự chuyển sang `https://`, và trình duyệt hiện ổ khoá
- [ ] Đăng ký bằng email: thư xác nhận tới, bấm link quay về đúng `novachat-ai.tech`
- [ ] Đăng nhập Google
- [ ] Gửi một câu: chữ hiện dần chứ không ra một cục ở cuối
- [ ] Gửi một ảnh và một tệp PDF
- [ ] Chia sẻ một đoạn chat, mở link trong cửa sổ ẩn danh
- [ ] Chọn bậc Nova: máy GPU thức dậy rồi trả lời, hoặc tự chuyển sang Gemini
- [ ] Xuất PDF và Word
