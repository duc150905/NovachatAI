import { useSyncExternalStore } from "react";
import { DEFAULT_TIER, isModelTier, type ModelTier } from "@/lib/models";

export const MODEL_TIER_STORAGE_KEY = "model_tier";

/**
 * Bậc chất lượng sống trong một kho Ở MỨC MODULE, không phải state của một
 * component. Lý do không phải chỉ để tránh trùng code giữa chat-client.tsx và
 * page.tsx (dù nó cũng làm được việc đó).
 *
 * Lỗi thật đã gặp: chat-client.tsx từng đọc localStorage trong useEffect() rồi
 * setTier(...). Trên lượt commit đầu tiên của component, React chạy MỌI effect
 * bị động theo thứ tự khai báo trong CÙNG một lượt — effect đọc localStorage
 * chạy trước, gọi setTier("smart") chỉ XẾP LỊCH một lần render lại, KHÔNG làm
 * mới closure của các effect đứng sau nó trong cùng lượt đó. Effect tự gửi tin
 * nhắn đầu (khi vào /chat?prompt=...) đứng sau, và closure của nó vẫn đang giữ
 * `tier` từ lần render lúc mount — tức DEFAULT_TIER. Nó gọi submitText() với
 * giá trị cũ, đặt didSendInitialPrompt.current = true, rồi lượt render lại (đã
 * có tier đúng) không bao giờ gửi lại tin đó nữa. Người chọn "Thông minh" trên
 * màn hình chào rồi gõ câu hỏi đầu tiên sẽ âm thầm nhận câu trả lời từ bậc rẻ.
 *
 * `useState` + `useEffect` không sửa được lỗi này bằng cách thêm dependency —
 * đây là lỗi THỨ TỰ CHẠY của effect, không phải thiếu dependency.
 *
 * Cách sửa: giữ giá trị hiện tại ở NGOÀI React (biến module), để bất cứ chỗ
 * nào — kể cả một closure cũ từ lượt render trước — cũng đọc được giá trị MỚI
 * NHẤT bằng một lệnh gọi hàm thường (getModelTier()), không phụ thuộc React đã
 * chạy xong effect nào. `useModelTier()` vẫn dùng cho phần RENDER (nút bấm cần
 * vẽ lại đúng nhãn khi tier đổi) — hai đường vào cùng một kho, một để render,
 * một để đọc tức thời ngoài render.
 *
 * `useSyncExternalStore` thay vì `useState` + `useEffect(() => setState(...), [])`
 * để hydrate từ localStorage: cùng lý do đã ghi trong use-is-mounted.ts —
 * setState đồng bộ trong effect bị react-hooks/set-state-in-effect coi là lỗi.
 * getServerSnapshot trả DEFAULT_TIER nên HTML server và lượt render đầu ở
 * client khớp nhau, không có hydration mismatch nào để sửa bằng effect.
 */

type Listener = () => void;

const listeners = new Set<Listener>();

// Giá trị đang có trong bộ nhớ tiến trình. Khởi tạo bằng DEFAULT_TIER để khớp
// getServerSnapshot (SSR không có localStorage).
let currentTier: ModelTier = DEFAULT_TIER;

// Chỉ đọc localStorage đúng MỘT LẦN, lần đầu tiên có ai đó cần giá trị này. Đọc
// mỗi lần gọi sẽ đè mất giá trị người dùng vừa chọn trong cùng phiên nếu một
// tab khác chưa kịp ghi localStorage.
let hydrated = false;

function readFromStorage(): ModelTier {
  // Không có `localStorage` (SSR, hoặc test chạy trong Node không jsdom): coi
  // như chưa ai lưu gì, dùng mặc định.
  if (typeof localStorage === "undefined") return DEFAULT_TIER;
  const saved = localStorage.getItem(MODEL_TIER_STORAGE_KEY);
  // `saved` đến từ localStorage nên KHÔNG được tin — validate qua isModelTier
  // giống hệt cách server không tin `tier` trong body request.
  return isModelTier(saved) ? saved : DEFAULT_TIER;
}

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  currentTier = readFromStorage();
}

/**
 * Đọc bậc hiện tại. Gọi được ở BẤT KỲ ĐÂU, kể cả ngoài React (closure cũ của
 * một effect, một callback đã tồn tại từ lượt render trước) — đây chính là
 * điều làm cho lỗi thứ tự effect mô tả ở trên không còn tái diễn được: đọc
 * bằng lệnh gọi hàm tại THỜI ĐIỂM GỬI, không phải đọc từ một biến đã "chụp"
 * sẵn lúc effect được tạo.
 */
export function getModelTier(): ModelTier {
  ensureHydrated();
  return currentTier;
}

/** Ghi bậc mới, lưu localStorage, và báo mọi component đang subscribe vẽ lại. */
export function setModelTier(next: ModelTier): void {
  ensureHydrated();
  if (currentTier === next) return;
  currentTier = next;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(MODEL_TIER_STORAGE_KEY, next);
  }
  for (const listener of listeners) listener();
}

/** Đăng ký nhận thông báo mỗi khi bậc đổi. Trả về hàm để huỷ đăng ký. */
export function subscribeModelTier(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getServerSnapshot(): ModelTier {
  return DEFAULT_TIER;
}

/**
 * Hook cho phần RENDER: component gọi hook này sẽ tự vẽ lại khi bậc đổi, dù
 * đổi từ chính nó hay từ một component khác (chat-input trong ChatClient và
 * chat-input trên trang chào /chat đều phải phản ánh cùng một lựa chọn).
 *
 * `setModelTier` là một hàm module-level ổn định (không đổi tham chiếu giữa
 * các lần render), nên dùng thẳng làm setter mà không cần bọc thêm useCallback.
 */
export function useModelTier(): [ModelTier, (next: ModelTier) => void] {
  const tier = useSyncExternalStore(subscribeModelTier, getModelTier, getServerSnapshot);
  return [tier, setModelTier];
}
