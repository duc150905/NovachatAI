import { describe, it, expect } from "vitest";
import {
  MODEL_TIERS,
  isQuotaTier,
  DEFAULT_TIER,
  TITLE_MODEL,
  isModelTier,
  toModelTier,
  getModelDisplayName,
} from "@/lib/models";

describe("isModelTier", () => {
  it("nhận đúng bốn giá trị hợp lệ", () => {
    expect(isModelTier("fast")).toBe(true);
    expect(isModelTier("smart")).toBe(true);
    expect(isModelTier("local")).toBe(true);
    expect(isModelTier("local-code")).toBe(true);
  });

  // Đây là kiểm tra bảo mật, không phải tiện ích: `tier` đến từ body của
  // client nên bất cứ thứ gì cũng có thể xuất hiện ở đây.
  it("từ chối mọi thứ khác, kể cả thứ trông giống", () => {
    expect(isModelTier("FAST")).toBe(false);
    expect(isModelTier("pro")).toBe(false);
    expect(isModelTier("")).toBe(false);
    expect(isModelTier(null)).toBe(false);
    expect(isModelTier(undefined)).toBe(false);
    expect(isModelTier(0)).toBe(false);
    expect(isModelTier({ tier: "fast" })).toBe(false);
    expect(isModelTier(["fast"])).toBe(false);
  });
});

describe("toModelTier", () => {
  it("giữ nguyên tier hợp lệ", () => {
    expect(toModelTier("smart")).toBe("smart");
  });

  it("mọi giá trị rác đều rơi về mặc định, không ném lỗi", () => {
    expect(toModelTier("gemini-3.7-flash")).toBe(DEFAULT_TIER);
    expect(toModelTier(undefined)).toBe(DEFAULT_TIER);
    expect(toModelTier(null)).toBe(DEFAULT_TIER);
  });

  it("mặc định là bậc rẻ, không phải bậc đắt", () => {
    expect(DEFAULT_TIER).toBe("fast");
  });
});

describe("MODEL_TIERS", () => {
  it("mỗi bậc có ít nhất một mắt xích", () => {
    expect(MODEL_TIERS.fast.chain.length).toBeGreaterThan(0);
    expect(MODEL_TIERS.smart.chain.length).toBeGreaterThan(0);
  });

  it("không có id nào trùng nhau trong toàn bộ hai chuỗi", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // gemini-2.5-flash-lite trả 404 "no longer available to new users" dù nó có
  // trong dashboard VÀ trong GET /v1beta/models. Không được để nó quay lại.
  it("không chứa model đã bị Google gỡ", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    expect(ids).not.toContain("gemini-2.5-flash-lite");
  });

  it("không dùng alias -latest", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    for (const id of ids) expect(id).not.toContain("-latest");
  });

  it("mắt xích nào cũng có tên hiển thị khác id", () => {
    for (const tier of Object.values(MODEL_TIERS)) {
      for (const link of tier.chain) {
        expect(link.name.length).toBeGreaterThan(0);
        expect(link.name).not.toBe(link.id);
      }
    }
  });
});

describe("TITLE_MODEL", () => {
  it("nằm trong bậc rẻ, không bao giờ tiêu quota bậc đắt", () => {
    const fastIds = MODEL_TIERS.fast.chain.map((l) => l.id);
    expect(fastIds).toContain(TITLE_MODEL);
  });

  // Đặt tiêu đề tại mắt xích THỨ HAI của bậc Nhanh là cốt lõi: mắt xích đầu
  // tiêu quota trực tiếp với câu trả lời người dùng đang xem stream, còn mắt
  // xích thứ hai chỉ ăn quỹ dự phòng. Nếu có ai xóa mắt xích đầu hay chèn
  // mắt xích nào trước nó, tiêu đề sẽ tranh quota với câu trả lời. Thử
  // "tối ưu hóa" chuỗi mà quên điều này là vô tình tạo ra bug hiệu năng.
  it("phải là mắt xích thứ hai, không phải thứ nhất", () => {
    expect(TITLE_MODEL).toBe(MODEL_TIERS.fast.chain[1].id);
    expect(TITLE_MODEL).not.toBe(MODEL_TIERS.fast.chain[0].id);
  });
});

describe("getModelDisplayName", () => {
  it("dịch id sang tên người đọc được", () => {
    expect(getModelDisplayName("gemini-3.7-flash")).toBe("Gemini 3.7 Flash");
  });

  // Model bị rút khỏi chuỗi vẫn phải giữ được tên đẹp: những câu trả lời nó đã
  // viết ra vẫn nằm trong database, và nhãn phải nói đúng ai đã viết.
  it("model đã rút khỏi chuỗi vẫn có tên đẹp, không tụt xuống id thô", () => {
    expect(MODEL_TIERS.smart.chain.map((l) => l.id)).not.toContain("gemini-3.7-flash");
    expect(getModelDisplayName("gemini-3.7-flash")).toBe("Gemini 3.7 Flash");
  });

  // Tin nhắn cũ có thể mang id của model đã bị gỡ khỏi chuỗi. Nhãn vẫn phải
  // hiện được gì đó, không được là chuỗi rỗng.
  it("id lạ thì trả về chính nó", () => {
    expect(getModelDisplayName("gemini-1.0-nonexistent")).toBe("gemini-1.0-nonexistent");
  });
});

describe("cờ tra cứu web", () => {
  it("chỉ ĐÚNG MỘT model được gắn supportsSearch", () => {
    // Gắn cờ nhầm cho một model Gemini 3.x là đủ để sập app: mọi lượt chat trả
    // 429 (họ Gemini 3 có 0 hạn mức Search grounding, đo trên AI Studio ngày
    // 31/08/2026), recordCooldown đọc 429 thành "model này hỏng" rồi cấm lần
    // lượt từng mắt xích cho tới khi cạn chuỗi. Bài test này là hàng rào cuối.
    const coCo = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].filter(
      (link) => link.supportsSearch
    );

    expect(coCo.map((link) => link.id)).toEqual(["gemini-2.5-flash"]);
  });

  it("bậc Thông minh có model tra cứu được, nhưng KHÔNG đặt nó lên đầu", () => {
    // Thiết kế đã đổi. Bản đầu bắt mắt xích đầu phải tra cứu được, và cái giá
    // là MỌI câu hỏi — kể cả "viết quicksort" — đều bị trả lời bằng model cũ
    // hơn. Nay thứ tự giữ nguyên "mới nhất trước", còn việc đẩy mắt xích tra
    // cứu lên đầu do `pickModel(..., { preferSearch })` làm theo TỪNG câu hỏi.
    expect(MODEL_TIERS.smart.chain.some((link) => link.supportsSearch)).toBe(true);
    expect(MODEL_TIERS.smart.chain[0].supportsSearch).toBeUndefined();
  });

  it("bậc Nhanh KHÔNG có model nào tra cứu", () => {
    // Cả hai đều là Flash-Lite họ Gemini 3 — 0 hạn mức.
    expect(MODEL_TIERS.fast.chain.every((link) => !link.supportsSearch)).toBe(true);
  });
});

describe("bậc tự host", () => {
  it("mọi mắt xích của bậc tự host chạy trên Ollama, mọi mắt xích còn lại chạy trên Google", () => {
    for (const link of [...MODEL_TIERS.local.chain, ...MODEL_TIERS["local-code"].chain]) {
      expect(link.provider).toBe("ollama");
    }
    for (const link of [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain]) {
      expect(link.provider).toBe("google");
    }
  });

  // google_search chỉ tồn tại trên Gemini. Bật cờ này cho model Ollama thì
  // route sẽ gắn một tool của Google vào lượt gọi tới Ollama.
  it("không mắt xích tự host nào tự nhận là tra cứu web được", () => {
    const local = [...MODEL_TIERS.local.chain, ...MODEL_TIERS["local-code"].chain];
    expect(local.some((link) => link.supportsSearch)).toBe(false);
  });

  // Bậc nào lọt vào QuotaTier thì rate-limit.ts sẽ tìm trần RATE_LIMIT_LOCAL_*
  // không tồn tại. Bậc nào bị loại nhầm thì Gemini mất bộ đếm.
  it("chỉ hai bậc Gemini tiêu hạn mức", () => {
    expect(isQuotaTier("fast")).toBe(true);
    expect(isQuotaTier("smart")).toBe(true);
    expect(isQuotaTier("local")).toBe(false);
    expect(isQuotaTier("local-code")).toBe(false);
  });

  it("model nhìn ảnh của bậc tự host là bản instruct, chạy trên Ollama", () => {
    for (const tier of ["local", "local-code"] as const) {
      const vision = MODEL_TIERS[tier].visionModel;
      expect(vision?.provider).toBe("ollama");
      expect(vision?.acceptsImages).toBe(true);
      // Tag mặc định là bản "thinking": 330 giây cho một tấm ảnh.
      expect(vision?.id).toMatch(/-instruct$/);
    }
    expect(MODEL_TIERS.fast.visionModel).toBeUndefined();
    expect(MODEL_TIERS.smart.visionModel).toBeUndefined();
  });

  it("nhãn của lượt có ảnh hiện tên model nhìn ảnh, không phải id thô", () => {
    const vision = MODEL_TIERS.local.visionModel!;
    expect(getModelDisplayName(vision.id)).toBe(vision.name);
  });

  it("bậc code chạy model coder, khác model của bậc local", () => {
    expect(MODEL_TIERS["local-code"].chain[0].id).toMatch(/coder/);
    expect(MODEL_TIERS["local-code"].chain[0].id).not.toBe(MODEL_TIERS.local.chain[0].id);
  });
});
