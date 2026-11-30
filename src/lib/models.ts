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

export type ModelTier = "fast" | "smart" | "local" | "local-code";

/** Mọi bậc chạy trên Ollama. Thêm bậc tự host mới thì thêm vào đây. */
const LOCAL_TIERS = ["local", "local-code"] as const;
type LocalTier = (typeof LOCAL_TIERS)[number];

/**
 * Những bậc tiêu hạn mức của Google, tức những bậc mà `rate-limit.ts` đếm.
 *
 * Các bậc tự host KHÔNG nằm ở đây: nó chạy trên máy của chủ app qua Ollama, không
 * có hạn mức ngày nào để bảo vệ. Giới hạn thật của nó là GPU — hỏi cùng lúc
 * thì người sau chờ người trước, chứ không có lượt nào bị "tiêu hết".
 */
export type QuotaTier = Exclude<ModelTier, LocalTier>;

export function isQuotaTier(tier: ModelTier): tier is QuotaTier {
  return !(LOCAL_TIERS as readonly ModelTier[]).includes(tier);
}

/**
 * Model chạy ở đâu.
 *
 * "google" = Gemini qua API key. "ollama" = model tự host, gọi qua endpoint
 * chuẩn OpenAI của Ollama (`OLLAMA_BASE_URL`, mặc định localhost). Chỗ DUY
 * NHẤT biến chữ này thành một model thật là `languageModelFor` trong
 * `model-provider.ts`.
 */
export type ModelProvider = "google" | "ollama";

export type ModelChainLink = {
  /** Id thật gửi cho nhà cung cấp — tên model Gemini, hoặc tên trong `ollama list`. */
  id: string;
  provider: ModelProvider;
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
  /**
   * Model tự host này NHÌN được ảnh. Chỉ có nghĩa với model Ollama: Gemini luôn
   * đọc ảnh, còn model Ollama không có cờ này thì ảnh bị đổi thành dòng ghi chú
   * trước khi gửi (`localModelMessages`).
   */
  acceptsImages?: boolean;
};

export type TierConfig = {
  label: string;
  chain: ModelChainLink[];
  /**
   * Model nhận những lượt có ẢNH, thay cho mắt xích đã chọn — chỉ ở bậc tự
   * host. Không phải một mắt xích của chuỗi: chuỗi chỉ tụt xuống khi mắt xích
   * trước HỎNG, còn đây là chọn theo NỘI DUNG lượt chat (route.ts quyết).
   */
  visionModel?: ModelChainLink;
};

/**
 * Model tự host của bậc "local".
 *
 * Mỗi bậc tự host đặt tiêu đề bằng CHÍNH model vừa trả lời (xem route.ts),
 * không phải `qwen3:1.7b` nhỏ hơn: GPU 4GB của
 * máy chủ app chỉ chứa được MỘT model 4B mỗi lúc. Dùng model khác để đặt tên
 * thì Ollama phải đẩy model trả lời ra khỏi VRAM, nạp model kia vào (~6 giây
 * đo được), rồi tin nhắn kế tiếp lại nạp ngược lại.
 */
const LOCAL_CHAT_MODEL: ModelChainLink = {
  id: "qwen3:4b-instruct",
  provider: "ollama",
  name: "Qwen3 4B Instruct",
};

/**
 * Model nhìn được ảnh, dùng chung cho cả hai bậc tự host.
 *
 * PHẢI là tag `-instruct`. Tag mặc định `qwen3-vl:4b` là bản "thinking": đo
 * 27/11/2026 nó suy nghĩ thầm hàng nghìn ký tự, lờ đi `think: false`, và mất
 * 330 giây cho một tấm ảnh. Bản instruct đọc cùng tấm hoá đơn tiếng Việt chính
 * xác từng dấu trong 17 giây (8 giây là nạp model), 5 giây khi đã nạp sẵn.
 *
 * Chỉ nhận lượt CÓ ẢNH, không thay model chữ: nó nặng hơn (4,0 GB, 54% chạy
 * trên CPU với GPU 4GB) nên chat chữ chỉ ~16 token/giây so với ~29 của
 * qwen3:4b-instruct, và thỉnh thoảng viết sai một chữ tiếng Việt.
 */
const LOCAL_VISION_MODEL: ModelChainLink = {
  id: "qwen3-vl:4b-instruct",
  provider: "ollama",
  name: "Qwen3 VL 4B Instruct",
  acceptsImages: true,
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
export const MODEL_TIERS: Record<ModelTier, TierConfig> = {
  // 500 + 500 = 1000 lượt/ngày.
  fast: {
    label: "Nhanh",
    chain: [
      { id: "gemini-3.5-flash-lite", provider: "google", name: "Gemini 3.5 Flash Lite" },
      { id: "gemini-3.1-flash-lite", provider: "google", name: "Gemini 3.1 Flash Lite" },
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
    // Thứ tự MỚI NHẤT TRƯỚC, như mọi bậc khác. `gemini-2.5-flash` nằm cuối dù
    // nó là model duy nhất tra cứu web được — và đó là chủ ý.
    //
    // Bản đầu đặt nó lên đầu để bậc này luôn tra cứu được, nhưng cái giá quá
    // đắt: MỌI câu hỏi, kể cả "viết quicksort", đều bị trả lời bằng một model
    // cũ hơn. Nay việc chọn model do `pickModel(..., { preferSearch })` quyết
    // theo từng câu hỏi: câu cần thông tin thực tế thì đẩy mắt xích tra cứu
    // được lên đầu, còn lại giữ nguyên thứ tự này.
    chain: [
      { id: "gemini-3.6-flash", provider: "google", name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash", provider: "google", name: "Gemini 3.5 Flash" },
      { id: "gemini-2.5-flash", provider: "google", name: "Gemini 2.5 Flash", supportsSearch: true },
      { id: "gemini-3-flash-preview", provider: "google", name: "Gemini 3 Flash Preview" },
    ],
  },
  // Model tự host qua Ollama. Không tốn hạn mức Google nên rate-limit.ts bỏ
  // qua bậc này (xem QuotaTier).
  //
  // Chỉ MỘT mắt xích, và đó là chủ ý: chuỗi dự phòng của Gemini sinh ra để
  // tránh model hết hạn mức, còn ở đây mọi model đều chạy trên cùng một máy —
  // máy tắt thì mắt xích thứ hai cũng tắt theo.
  //
  // `qwen3:4b-instruct` chứ không phải `qwen3:4b`: bản sau "suy nghĩ" trước khi
  // trả lời, chậm hơn hẳn trên GPU laptop. Model này CHỈ ĐỌC CHỮ: PDF được bóc
  // thành chữ, còn lượt có ảnh chuyển sang `visionModel` (xem route.ts).
  local: {
    label: "Cục bộ",
    chain: [LOCAL_CHAT_MODEL],
    visionModel: LOCAL_VISION_MODEL,
  },
  // Model tự host chuyên code. Bậc RIÊNG chứ không phải mắt xích thứ hai của
  // "local": chuỗi chỉ tụt xuống khi mắt xích trước hỏng, nên đặt nó sau
  // qwen3 thì nó gần như không bao giờ chạy. Người dùng tự chọn bậc này khi
  // hỏi về code.
  //
  // Đổi qua lại giữa hai bậc tự host thì Ollama phải nạp lại model vào VRAM
  // (~6 giây cho lượt đầu sau khi đổi) — GPU 4GB chỉ chứa được một model.
  //
  // Đây là bản 3B, nhỏ hơn qwen3 4B và có ngữ cảnh 32K token thay vì 256K:
  // giỏi viết và sửa code hơn, nhưng trò chuyện tiếng Việt kém hơn.
  "local-code": {
    label: "Code cục bộ",
    chain: [{ id: "qwen2.5-coder:3b", provider: "ollama", name: "Qwen2.5 Coder 3B" }],
    // Ảnh chụp màn hình lỗi, sơ đồ... cũng là chuyện của người hỏi code.
    visionModel: LOCAL_VISION_MODEL,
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
  return (
    value === "fast" ||
    value === "smart" ||
    (LOCAL_TIERS as readonly unknown[]).includes(value)
  );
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
    // Lượt có ảnh lưu id của model nhìn ảnh, không phải của mắt xích.
    if (tier.visionModel?.id === modelId) return tier.visionModel.name;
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
