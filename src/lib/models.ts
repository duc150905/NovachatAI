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
  // 5 x 20 = 100 lượt/ngày. Dòng này tiêu token gấp ~4,4 lần dòng Lite vì nó
  // suy nghĩ thầm trước khi trả lời, và phần đó vẫn tính vào TPM.
  //
  // `gemini-3-flash-preview` là bản preview, Google rút lúc nào cũng được. Nó
  // nằm CUỐI chuỗi nên mất đi chỉ là chuỗi ngắn lại 20 lượt — miễn là lỗi 404
  // được xử lý như "bỏ qua model này" (xem model-cooldown.ts).
  smart: {
    label: "Thông minh",
    chain: [
      { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash" },
      { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" },
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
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
 * Id lạ trả về chính nó chứ không trả chuỗi rỗng: tin nhắn cũ có thể mang id
 * của model đã bị gỡ khỏi chuỗi, và nhãn vẫn phải hiện được gì đó.
 */
export function getModelDisplayName(modelId: string): string {
  for (const tier of Object.values(MODEL_TIERS)) {
    const link = tier.chain.find((candidate) => candidate.id === modelId);
    if (link) return link.name;
  }
  return modelId;
}
