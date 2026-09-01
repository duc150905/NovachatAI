/**
 * Nguồn sự thật duy nhất về model.
 *
 * MỌI id trong file này đã được gọi thật một lần vào 22/08/2026 và trả lời
 * được. Đây không phải thủ tục thừa: `gemini-2.5-flash-lite` có trong dashboard
 * của Google AI Studio (ghi hạn mức 20 RPD) VÀ có trong danh sách trả về từ
 * `GET /v1beta/models`, nhưng gọi thật thì trả 404 "no longer available to new
 * users". Hai nguồn tra cứu đều sai; chỉ lượt gọi thật là đúng.
 *
 * Kiểu model của `@ai-sdk/google` kết thúc bằng `(string & {})` nên nó nhận mọi
 * chuỗi — một id sai vẫn build xanh, lint sạch, và nổ lúc chạy.
 *
 * CỐ Ý KHÔNG dùng alias `gemini-flash-latest` / `gemini-flash-lite-latest` dù
 * chúng tồn tại: hạn mức tính theo từng model, mà alias hôm nay trỏ vào model A
 * và tháng sau trỏ vào model B — bảng cooldown sẽ không biết nó vừa cấm ai.
 */

export type ModelTier = "fast" | "smart";

export type ModelChainLink = {
  /** Id thật gửi cho `google()`. */
  id: string;
  /** Tên hiện cho người đọc, dùng cả trong menu lẫn nhãn dưới câu trả lời. */
  name: string;
  /**
   * Model này có hạn mức Search grounding hay không.
   *
   * Đo trên AI Studio ngày 31/08/2026: mục Tools gộp theo HỌ, và chỉ họ Gemini
   * 2.5 có hạn mức (1,5K lượt/ngày). Toàn bộ Gemini 3.x là 0/0. Những dòng
   * "0 / 500" trong cùng bảng là của Map grounding — tool KHÁC, rất dễ nhìn
   * nhầm. Đã kiểm bằng thí nghiệm tách biến: cùng một model, cùng một câu hỏi,
   * không tool thì trả lời bình thường, bật google_search thì 429 ngay.
   *
   * ĐỪNG bật cờ này theo phỏng đoán. Gửi tool cho model không có hạn mức thì
   * mọi lượt chat trả 429, `recordCooldown` đọc 429 thành "model này hỏng" rồi
   * cấm lần lượt từng mắt xích cho tới khi cạn chuỗi — người dùng nhận
   * ALL_MODELS_EXHAUSTED, tức app chết hoàn toàn vì đúng một dòng cờ.
   */
  supportsSearch?: boolean;
};

/**
 * Mỗi bậc là một CHUỖI có thứ tự, không phải một model.
 *
 * Đây là điểm mấu chốt của tính năng: các model mạnh chỉ có 20 lượt/ngày cho cả
 * app, bày một cái lên menu thì nó chết sau mười phút. Nối năm cái lại thành
 * một bậc thì bậc đó có 100 lượt — đủ để là một tính năng thật.
 *
 * Người dùng chọn MỘT MỨC CHẤT LƯỢNG, không chọn một model. Vì vậy nút bấm
 * không bao giờ được ghi tên một model cụ thể (xem model-picker.tsx).
 */
export const MODEL_TIERS: Record<ModelTier, { label: string; chain: ModelChainLink[] }> = {
  // 500 + 500 = 1000 lượt/ngày.
  fast: {
    label: "Nhanh",
    chain: [
      { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite" },
      { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite" },
    ],
  },
  // 4 x 20 = 80 lượt/ngày.
  //
  // `gemini-3.7-flash` ĐÃ BỊ RÚT khỏi chuỗi ngày 22/08/2026, dù nó là model
  // mạnh nhất và vẫn gọi được. Lý do: mới nhất nghĩa là đông nhất — ba trên bốn
  // lượt gọi liên tiếp trả 503 "experiencing high demand", và chủ dự án dùng
  // thật thì thấy rõ là ì. Nó nằm ở mắt xích đầu nên MỌI người chọn bậc Thông
  // minh đều đâm vào nó trước, và mỗi lần nó bận thì streamText còn thử lại hai
  // lần với backoff trước khi chịu tụt xuống.
  //
  // Cái giá đã biết và đã chấp nhận: bậc này mất 20 lượt/ngày (100 → 80). Đổi
  // lại là mọi câu trả lời đều bắt đầu từ một model chịu tải được.
  //
  // Muốn đưa nó về thì thêm lại vào CUỐI mảng, đừng thêm vào đầu. Dòng này tiêu token gấp ~4,4 lần dòng Lite vì nó
  // suy nghĩ thầm trước khi trả lời, và phần đó vẫn tính vào TPM.
  //
  // `gemini-3-flash-preview` là bản preview, Google rút lúc nào cũng được. Nó
  // nằm CUỐI chuỗi nên mất đi chỉ là chuỗi ngắn lại 20 lượt — miễn là lỗi 404
  // được xử lý như "bỏ qua model này" (xem model-cooldown.ts).
  smart: {
    label: "Thông minh",
    // `gemini-2.5-flash` đứng ĐẦU dù không phải model mới nhất, vì nó là model
    // DUY NHẤT trong cả hai chuỗi vừa trả lời được vừa tra cứu web được. Để nó
    // ở giữa chuỗi thì gần như không lượt nào tra cứu được — chuỗi chỉ tụt
    // xuống mắt xích sau khi mắt xích trước hỏng, mà điều đó hiếm khi xảy ra.
    //
    // Cái giá, đã cân nhắc và chấp nhận: bậc Thông minh dùng một model cũ hơn
    // cho MỌI câu hỏi, kể cả câu không cần tra cứu. Đổi lại là giữ được hành vi
    // "model tự quyết khi nào cần tìm", không phải thêm nút bật/tắt.
    chain: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", supportsSearch: true },
      { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" },
      { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview" },
    ],
  },
};

export const DEFAULT_TIER: ModelTier = "fast";

/**
 * Đặt tiêu đề LUÔN dùng model này, không theo bậc người dùng chọn.
 *
 * Sinh 6 chữ không cần model biết suy nghĩ, và generateChatTitle đã có sẵn
 * phương án dự phòng nếu lượt gọi hỏng. Với khách xem demo hay mở nhiều đoạn
 * chat ngắn, lượt đặt tiêu đề chiếm gần một phần ba tổng số lượt gọi — đẩy hết
 * sang model 500-lượt là khoản tiết kiệm lớn nhất của tính năng này.
 *
 * CỐ Ý trùng mắt xích THỨ HAI của bậc Nhanh, không phải mắt xích thứ nhất: đặt
 * ở mắt xích đầu thì tiêu đề tranh quota với chính câu trả lời đang hiển thị,
 * còn ở đây nó chỉ hao quỹ dự phòng. Nếu về sau tiêu đề ăn quá nhiều thì cho nó
 * một model riêng, ĐỪNG đổi thứ tự chuỗi.
 */
export const TITLE_MODEL = "gemini-3.1-flash-lite";

/**
 * `tier` đến từ body của client nên KHÔNG được tin. Đây là kiểm tra bảo mật,
 * cùng tinh thần với cách `truncateAfterMessageId` đang được xử lý trong
 * api/chat/route.ts.
 */
export function isModelTier(value: unknown): value is ModelTier {
  return value === "fast" || value === "smart";
}

/** Không ném lỗi: giá trị lạ hoặc thiếu đều về bậc rẻ. */
export function toModelTier(value: unknown): ModelTier {
  return isModelTier(value) ? value : DEFAULT_TIER;
}

/**
 * Tên của những model ĐÃ TỪNG nằm trong chuỗi và nay đã bị rút.
 *
 * Rút một model khỏi MODEL_TIERS không xoá được lịch sử: những tin nhắn cũ vẫn
 * mang id của nó trong `messages.model`, và nhãn dưới câu trả lời vẫn phải nói
 * đúng model nào đã viết ra câu đó. Không có bảng này thì nhãn tụt xuống id thô
 * — người đọc thấy "gemini-3.7-flash" thay vì "Gemini 3.7 Flash".
 *
 * Thêm vào đây mỗi khi rút một model khỏi chuỗi, đừng xoá dòng nào.
 */
const RETIRED_MODEL_NAMES: Record<string, string> = {
  "gemini-3.7-flash": "Gemini 3.7 Flash",
};

/**
 * Id hoàn toàn lạ thì trả về chính nó chứ không trả chuỗi rỗng — nhãn vẫn phải
 * hiện được gì đó.
 */
export function getModelDisplayName(modelId: string): string {
  for (const tier of Object.values(MODEL_TIERS)) {
    const link = tier.chain.find((candidate) => candidate.id === modelId);
    if (link) return link.name;
  }
  return RETIRED_MODEL_NAMES[modelId] ?? modelId;
}

/**
 * Bậc này có model nào tra cứu web được không.
 *
 * Đọc từ chính `MODEL_TIERS` chứ không gõ tay tên bậc: thêm cờ cho một model
 * mà quên sửa chỗ này thì giao diện sẽ im lặng sai — hoặc giấu nhãn ở bậc có
 * tra cứu, hoặc hiện nhãn ở bậc không có.
 *
 * Dùng `some` chứ không phải mắt xích đầu: chuỗi có thể tụt xuống mắt xích
 * không tra cứu được, nên đây là câu trả lời cho "bậc này CÓ THỂ tìm không",
 * không phải "lượt này có tìm không" — thứ mà client không có cách nào biết.
 */
export function tierCanSearch(tier: ModelTier): boolean {
  return MODEL_TIERS[tier].chain.some((link) => link.supportsSearch === true);
}
