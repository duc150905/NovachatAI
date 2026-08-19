This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Chạy test

Test chia hai loại. Loại thuần chạy ngay:

```bash
npm test
```

Loại chạm database cần một Postgres riêng — **không bao giờ** dùng database thật,
vì test có `TRUNCATE` bảng. Bật container trước:

```bash
docker compose up -d
```

rồi `npm test` lại. Tắt khi xong bằng `docker compose down`.

Container chạy ở cổng 5433 (không phải 5432, để khỏi đụng Postgres cài sẵn trên
máy) và không có volume, nên dữ liệu mất khi tắt — đó là điều mong muốn.

`tests/setup.ts` tự ghi đè `DATABASE_URL` sang container và **từ chối chạy** nếu
giá trị đó trông giống Supabase. Đừng gỡ lớp chặn đó.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
