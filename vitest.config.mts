import { defineConfig } from "vitest/config";

// Đuôi .mts chứ không phải .ts: package.json không khai "type": "module", nên
// một file .ts ở gốc bị nạp như CommonJS và Vite cảnh báo về cú pháp ESM trong đó.
export default defineConfig({
  resolve: {
    // Alias `@/` lấy thẳng từ tsconfig, để test import y hệt code thật. Vite hỗ
    // trợ sẵn từ bản này — KHÔNG cần gói `vite-tsconfig-paths`.
    tsconfigPaths: true,
  },
  test: {
    // node chứ không phải jsdom: đợt này không test giao diện, và jsdom kéo theo
    // một môi trường DOM giả mà không test nào ở đây cần.
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    // .tsx cũng được nhận: từ 31/08/2026 dự án có test dựng component thật.
    // Chúng KHÔNG chạy ở môi trường node như phần còn lại — mỗi tệp tự khai
    // `@vitest-environment jsdom` ở đầu tệp. Cố ý làm theo từng tệp thay vì đổi
    // `environment` toàn cục: jsdom dựng cả một DOM giả cho mỗi tệp test, và
    // 50 tệp test thuần không có lý do gì phải trả cái giá đó.
    include: ["tests/**/*.test.{ts,tsx}"],
    // Test chạm DB dùng CHUNG một database, nên chạy song song nhiều file sẽ
    // giẫm lên nhau khi TRUNCATE. Ép chạy tuần tự.
    fileParallelism: false,
    // Lần chạy đầu phải chạy toàn bộ migration, chậm hơn hẳn các lần sau.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
