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
    include: ["tests/**/*.test.ts"],
    // Test chạm DB dùng CHUNG một database, nên chạy song song nhiều file sẽ
    // giẫm lên nhau khi TRUNCATE. Ép chạy tuần tự.
    fileParallelism: false,
    // Lần chạy đầu phải chạy toàn bộ migration, chậm hơn hẳn các lần sau.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
