# Image chạy NovaChat ở chế độ production, dùng cho tự host (xem deploy/).
#
# Ba tầng, mỗi tầng một việc. Chỉ tầng cuối nằm trong image chạy thật, nên công
# cụ build và mã nguồn không đi theo lên máy chủ.
#
#   deps    → cài node_modules từ package-lock.json
#   builder → next build, ra .next/standalone
#   runner  → chỉ chép kết quả build, chạy bằng user không phải root
#
# Dùng bản Debian (bookworm-slim), không dùng Alpine: @napi-rs/canvas và sharp
# mang tệp nhị phân riêng cho glibc, và CI cũng build trên glibc (ubuntu).

# ---------- deps ----------
FROM node:24-bookworm-slim AS deps
WORKDIR /app
# Chỉ chép hai tệp này trước: đổi mã nguồn mà không đổi thư viện thì Docker
# dùng lại lớp `npm ci` đã có, không cài lại từ đầu.
COPY package.json package-lock.json ./
RUN npm ci

# ---------- builder ----------
FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Biến NEXT_PUBLIC_* được Next DÁN THẲNG vào mã chạy trên trình duyệt lúc build,
# nên phải có ở đây, đặt lúc chạy container là đã muộn. Chúng công khai sẵn
# (ai mở trang cũng đọc được), nên truyền bằng build arg là đúng chỗ.
# Khoá bí mật thì KHÔNG bao giờ truyền ở đây: build arg nằm lại trong lịch sử image.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
# Có giá trị mặc định vì `src/lib/site.ts` dùng `??`: một chuỗi RỖNG không bị
# coi là "chưa đặt", và địa chỉ rỗng làm hỏng toàn bộ thẻ Open Graph.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:8080
# Rỗng là không có ô CAPTCHA.
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_TELEMETRY_DISABLED=1

# `src/db/index.ts` ném lỗi ngay khi thiếu DATABASE_URL, và `next build` có nạp
# nó khi thu thập dữ liệu các route. Địa chỉ GIẢ là đủ: thư viện `postgres` chỉ
# kết nối khi có truy vấn thật, và build không truy vấn gì (CI cũng làm y hệt).
# Đặt ngay trên dòng RUN thay vì ENV để nó không lọt sang lúc chạy; địa chỉ
# thật chỉ đến từ biến môi trường của container.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    GOOGLE_GENERATIVE_AI_API_KEY=build-placeholder \
    npm run build

# ---------- runner ----------
FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# server.js tối giản không tự chép `public` và `.next/static` (tài liệu Next,
# mục output: standalone), nên chép tay. Thiếu `public` thì mất cả font mà bản
# xuất PDF đọc lúc chạy.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

# Image node có sẵn user `node`. Không chạy bằng root: lỡ có lỗ hổng trong app
# thì kẻ tấn công cũng chỉ có quyền của user thường trong container.
USER node
EXPOSE 3000
CMD ["node", "server.js"]
