/**
 * Đánh thức GPU trước khi gọi model tự host.
 *
 * Server trên Modal tắt hẳn khi không ai dùng (không tốn tiền), và lúc đó nó
 * KHÔNG giữ request lại để chờ: proxy trả 503 "no upstreams available" ngay lập
 * tức rồi mới bật container ở phía sau. Đo 15/12/2026: 26 giây từ cú gọi đầu tới
 * lúc sẵn sàng. Gọi thẳng `streamText` thì người đầu tiên luôn nhận lỗi.
 *
 * Nên hỏi trước bằng `GET /models` (không sinh chữ, gần như miễn phí):
 *   200 + có model  → "ready"
 *   503             → đang khởi động, hỏi lại tới khi được hoặc hết giờ
 *   mọi thứ khác    → "unavailable" NGAY: sai token (401), app đã gỡ (404), hết
 *                     credit, Ollama không chạy. Chờ thêm không giúp gì, và route
 *                     chuyển lượt này sang Gemini.
 */

/** Khởi động nguội đo được 26 giây; hết chừng này mà chưa lên thì dùng Gemini. */
export const WAKE_TIMEOUT_MS = 75_000;
const POLL_INTERVAL_MS = 1_500;
/** Một lần hỏi không được treo: hỏng mạng phải lộ ra trong vài giây. */
const PROBE_TIMEOUT_MS = 10_000;
/**
 * Vừa thấy GPU thức thì tin trong chừng này mà không hỏi lại, cho mỗi tin nhắn
 * khỏi tốn thêm một vòng mạng sang Mỹ. PHẢI ngắn hơn `scaledown_window` (5 phút)
 * trong deploy/modal/ollama_app.py: container sống ít nhất chừng đó sau request
 * cuối.
 */
export const AWAKE_TTL_MS = 4 * 60_000;

export type WakeResult =
  | { state: "ready" }
  | { state: "aborted" }
  | { state: "unavailable"; reason: string };

const awakeUntil = new Map<string, number>();

/** Gọi khi một lượt gọi model hỏng: lần sau phải hỏi lại chứ không tin bộ nhớ. */
export function forgetAwake(): void {
  awakeUntil.clear();
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}

export async function wakeModelServer(options: {
  baseURL: string;
  apiKey?: string;
  modelId: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  pollMs?: number;
}): Promise<WakeResult> {
  const { baseURL, apiKey, modelId, signal } = options;
  const key = `${baseURL}|${modelId}`;
  if ((awakeUntil.get(key) ?? 0) > Date.now()) return { state: "ready" };

  const deadline = Date.now() + (options.timeoutMs ?? WAKE_TIMEOUT_MS);
  while (true) {
    if (signal?.aborted) return { state: "aborted" };

    let response: Response;
    try {
      const probeTimeout = AbortSignal.timeout(PROBE_TIMEOUT_MS);
      response = await fetch(`${baseURL}/models`, {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        signal: signal ? AbortSignal.any([signal, probeTimeout]) : probeTimeout,
        cache: "no-store",
      });

      if (response.ok) {
        const body = (await response.json()) as { data?: { id: string }[] | null };
        if (!body.data?.some((model) => model.id === modelId)) {
          return { state: "unavailable", reason: `server chưa tải model ${modelId}` };
        }
        awakeUntil.set(key, Date.now() + AWAKE_TTL_MS);
        return { state: "ready" };
      }
      // Đọc bỏ thân để kết nối được trả về, không treo lại qua mỗi vòng hỏi.
      await response.body?.cancel();
    } catch (error) {
      if (signal?.aborted) return { state: "aborted" };
      return {
        state: "unavailable",
        reason: `không kết nối được: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    if (response.status !== 503) {
      return { state: "unavailable", reason: `server trả HTTP ${response.status}` };
    }
    if (Date.now() >= deadline) {
      return { state: "unavailable", reason: "GPU chưa sẵn sàng sau thời gian chờ" };
    }
    await sleep(options.pollMs ?? POLL_INTERVAL_MS, signal);
  }
}
