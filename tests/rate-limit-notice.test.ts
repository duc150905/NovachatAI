import { describe, expect, it } from "vitest";
import { decideRetry } from "@/lib/chat-retry";
import {
  canSendAgain,
  formatRateLimited,
  parseRateLimited,
  rateLimitNotice,
  type RateLimit,
} from "@/lib/rate-limit-notice";

/** 15:00 ngày 26/12 giờ Việt Nam = nửa đêm giờ Thái Bình Dương. */
const REOPENS_AT = Date.UTC(2026, 11, 26, 8, 0);

function limit(tier: RateLimit["tier"], blocked: Partial<RateLimit["blocked"]>, gpuDown = false): RateLimit {
  return { tier, blocked: { fast: null, smart: null, local: null, ...blocked }, reopensAt: REOPENS_AT, gpuDown };
}
const notice = (...args: Parameters<typeof limit>) => rateLimitNotice(limit(...args), "Asia/Ho_Chi_Minh");

describe("câu báo hết lượt", () => {
  it("hết một mức Gemini: nêu đúng mức đó và mời mọi mức còn lượt", () => {
    expect(notice("fast", { fast: "user-daily" })).toBe(
      "Bạn đã dùng hết lượt Nhanh hôm nay. Đổi sang Thông minh hoặc Nova để chat tiếp."
    );
    expect(notice("smart", { smart: "user-daily", local: "user-daily" })).toBe(
      "Bạn đã dùng hết lượt Thông minh hôm nay. Đổi sang Nhanh để chat tiếp."
    );
  });

  it.each(["fast", "smart"] as const)("hết cả hai mức Gemini, đang chọn %s: nói cả hai, mời sang Nova", (tier) => {
    expect(notice(tier, { fast: "user-daily", smart: "user-daily" })).toBe(
      "Bạn đã dùng hết lượt Gemini hôm nay (cả Nhanh và Thông minh). Đổi sang Nova để chat tiếp."
    );
  });

  it.each(["local", "local-code"] as const)("hết Nova, đang chọn %s: nói rõ là chung với Nova Code", (tier) => {
    expect(notice(tier, { local: "user-daily", smart: "user-daily" })).toBe(
      "Bạn đã dùng hết mức Nova hôm nay (tính chung với Nova Code). Đổi sang Nhanh để chat tiếp."
    );
  });

  it.each(["local", "local-code"] as const)("cả app hết mức Nova, đang chọn %s: không nói là người này dùng hết", (tier) => {
    expect(notice(tier, { local: "app-daily", smart: "user-daily" })).toBe(
      "Hôm nay cả app đã dùng hết mức Nova (tính chung với Nova Code). Đổi sang Nhanh để chat tiếp."
    );
  });

  it.each(["fast", "smart", "local", "local-code"] as const)("hết tất cả, đang chọn %s: hẹn đúng giờ mở lại", (tier) => {
    expect(notice(tier, { fast: "user-daily", smart: "user-daily", local: "user-daily" })).toBe(
      "Bạn đã dùng hết lượt của mọi mức hôm nay. Lượt mới mở lại lúc 15:00 ngày 26/12."
    );
  });

  it("giờ mở lại hiện theo múi giờ của người xem", () => {
    const all = limit("fast", { fast: "user-daily", smart: "user-daily", local: "user-daily" });
    expect(rateLimitNotice(all, "UTC")).toContain("08:00 ngày 26/12");
  });

  it("mức kia hết vì lượt CHUNG của app thì không đổ cho người dùng đã xài hết", () => {
    const text = notice("fast", { fast: "user-daily", smart: "app-daily", local: "user-daily" });
    expect(text).toBe("Bạn đã dùng hết lượt Nhanh hôm nay. Lượt mới mở lại lúc 15:00 ngày 26/12.");
  });

  it("cả app hết lượt", () => {
    expect(notice("fast", { fast: "app-daily", smart: "user-daily" })).toBe(
      "Hôm nay mức Nhanh đã hết lượt chung của cả app. Đổi sang Nova để chat tiếp."
    );
  });

  it("quá tải theo giờ: tự mở lại sớm nên không hẹn giờ mở lại của ngày", () => {
    expect(notice("fast", { fast: "app-hourly", smart: "user-daily", local: "user-daily" })).toBe(
      "Mức Nhanh đang quá tải trong giờ này. Thử lại sau ít phút nhé."
    );
  });

  it("gửi Nova quá nhanh: bảo chờ một phút, không đuổi sang mức khác", () => {
    expect(notice("local-code", { local: "user-minute" })).toBe(
      "Bạn gửi cho Nova hơi nhanh. Chờ khoảng một phút rồi thử lại nhé."
    );
  });

  it("hết Gemini mà Nova chỉ kẹt trần phút: hẹn một phút chứ không hẹn cả ngày", () => {
    expect(notice("fast", { fast: "user-daily", smart: "user-daily", local: "user-minute" })).toBe(
      "Bạn đã dùng hết lượt Gemini hôm nay (cả Nhanh và Thông minh). Chờ khoảng một phút rồi đổi sang Nova nhé."
    );
  });

  describe("GPU của Nova hỏng và lượt dự phòng sang Nhanh cũng bị chặn", () => {
    it("nói về Nova trước, vì đó là mức người dùng đang chọn", () => {
      expect(notice("local", { fast: "user-daily", smart: "user-daily" }, true)).toBe(
        "Nova đang không khởi động được, và lượt Nhanh của bạn hôm nay cũng đã hết. Thử lại Nova sau ít phút nhé."
      );
    });

    it("Thông minh còn lượt thì mời, và không bao giờ mời sang chính Nova", () => {
      expect(notice("local-code", { fast: "app-daily" }, true)).toBe(
        "Nova đang không khởi động được, và mức Nhanh hôm nay cũng đã hết lượt chung của cả app. Đổi sang Thông minh để chat tiếp."
      );
      expect(notice("local", { fast: "app-hourly" }, true)).toBe(
        "Nova đang không khởi động được, và mức Nhanh cũng đang quá tải trong giờ này. Đổi sang Thông minh để chat tiếp."
      );
    });
  });
});

describe("đường dây giữa route và giao diện", () => {
  it("gửi đi rồi đọc lại ra đúng thứ ban đầu", () => {
    const sent = limit("local-code", { fast: "app-hourly", smart: "user-daily", local: "user-minute" }, true);
    expect(parseRateLimited(formatRateLimited(sent))).toEqual(sent);
  });

  it("bỏ qua chuỗi lỗi không phải của trần lượt, kể cả bản hỏng", () => {
    for (const text of ["ALL_MODELS_EXHAUSTED", "Unauthorized", "RATE_LIMITED:user-daily:fast:none", "RATE_LIMITED:{}"]) {
      expect(parseRateLimited(text)).toBeNull();
    }
  });

  it("chạm trần KHÔNG kích hoạt tự động gửi lại", () => {
    // Coi lỗi này là đáng thử lại thì client đâm vào tường liên tục, mỗi lần một
    // request thật.
    const errorMessage = formatRateLimited(limit("fast", { fast: "user-daily" }));
    expect(decideRetry({ errorMessage, attempts: 0, maxAttempts: 3 })).toEqual({
      retry: false,
      reason: "not-retryable",
    });
  });
});

describe("có cho gửi lại không", () => {
  it("mức đang chọn hết lượt thì không; đổi sang mức còn lượt thì có", () => {
    const l = limit("fast", { fast: "user-daily", smart: "app-daily" });
    expect(canSendAgain(l, "fast")).toBe(false);
    expect(canSendAgain(l, "smart")).toBe(false);
    expect(canSendAgain(limit("local", { local: "app-daily" }), "local-code")).toBe(false);
    expect(canSendAgain(l, "local")).toBe(true);
    expect(canSendAgain(l, "local-code")).toBe(true);
  });

  it("trần tự mở lại sớm thì vẫn cho", () => {
    expect(canSendAgain(limit("local", { local: "user-minute" }), "local")).toBe(true);
    expect(canSendAgain(limit("fast", { fast: "app-hourly" }), "fast")).toBe(true);
  });

  it("GPU hỏng: Nova vẫn thử lại được, vì server có thể đã dậy", () => {
    expect(canSendAgain(limit("local", { fast: "user-daily" }, true), "local")).toBe(true);
  });
});
