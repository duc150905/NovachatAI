# Kế hoạch triển khai: giao diện điện thoại cho trang chat

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ở màn hình ≤639px, thanh bên rời khỏi bố cục và trở thành ngăn kéo phủ lên, để khung chat lấy trọn chiều ngang điện thoại.

**Architecture:** Bố cục của tầng điện thoại do CSS quyết định (biến thể `max-sm:` của Tailwind trên thẻ `<aside>` sẵn có), nên nó đúng ngay từ khung hình đầu tiên, không chờ JavaScript. JavaScript chỉ sở hữu đúng một biến — ngăn kéo đang mở hay đóng — và biến đó nằm trong một client component mới bọc quanh thanh bên. Logic `isCollapsed` của tầng máy tính không bị đụng tới.

**Tech Stack:** Next.js 16.2.6 App Router, React 19, Tailwind CSS v4 (breakpoint mặc định, `sm` = 640px), lucide-react.

**Spec:** `docs/superpowers/specs/2026-08-19-mobile-chat-layout-design.md`

**Nhánh:** `mobile-chat-layout` (đã tồn tại, spec đã commit ở `31f5278`).

## Global Constraints

- **Không có test tự động cho việc này.** Vitest của dự án chạy trên Node, không có DOM, và dự án không cài `jsdom` hay `@testing-library/*`. **Đừng cài thêm** để "làm TDD cho đúng lệ" — spec đã quyết định không làm. Vòng kiểm của mỗi task là `npm run lint` cộng phần kiểm bằng mắt ghi trong task đó.
- **Tầng 1024px không được đổi hành vi.** `NARROW_QUERY`, `toggleCollapse`, `isNarrow`, và khoá `sidebar_collapsed` trong `localStorage` giữ nguyên. Đây là thứ dễ hỏng nhất khi thêm một breakpoint mới.
- **Không thêm media query mới trong JavaScript.** Tầng ≤639px phải đúng từ khung hình đầu tiên; media query trong JS chỉ chạy sau khi mount và gây nhấp nháy — đúng lỗi mà `isCollapsed` đang mắc.
- Breakpoint là `max-sm:` của Tailwind, tức `≤639.98px`. Dự án không sửa breakpoint trong `@theme`, nên `sm` = 40rem = 640px.
- Ngăn kéo rộng **300px**, bằng hằng số `SIDEBAR_WIDTH` sẵn có.
- Vùng bấm tối thiểu **44px** mỗi chiều ở tầng này.
- Chồng lớp: ngăn kéo `z-50`, nền mờ `z-40`, nút hamburger `z-30`. Phải cao hơn `ChatMenu` (`z-30`) và thấp hơn lightbox (`z-[100]`), hộp thoại (`z-[150]`), toast (`z-[200]`).
- Comment trong code viết bằng tiếng Việt, giải thích **vì sao** chứ không phải **làm gì** — theo đúng lối viết đang có trong `src/components/chat/`.
- Commit message viết tiếng Anh, theo giọng của các commit gần đây (câu hoàn chỉnh, giải thích lý do), kết thúc bằng dòng `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

## Cơ chế CSS: đã kiểm bằng thực nghiệm, không phải suy đoán

Cả kế hoạch đứng trên một giả định: class `max-sm:` ghi đè được class thường trên
cùng một thẻ. Đã biên dịch thử bằng chính `tailwindcss@4.3.0` trong
`node_modules` của dự án và xác nhận ba điều:

- `max-sm` biên dịch thành `@media (width < 40rem)` — đúng ≤639.98px.
- Tailwind phát các utility có variant **sau** utility trần cùng loại:
  `.relative` rồi mới tới `.max-sm\:fixed`, `.z-20` rồi mới tới `.max-sm\:z-50`.
  Hai bên cùng độ đặc hiệu nên thứ tự nguồn quyết định — và thứ tự đó đứng về
  phía `max-sm:`.
- `max-sm:!w-[300px]` cho ra `width: 300px !important`, đủ để thắng inline style.
  (Tailwind v4 chuộng dạng dấu chấm than đặt ở **cuối** tên utility, nhưng dạng
  đặt ở đầu vẫn biên dịch y hệt ở 4.3.0. Dùng dạng nào cũng được, đừng đổi qua
  lại giữa hai dạng trong cùng một tệp. Cũng đừng viết dạng còn lại ra file
  markdown trong repo: Tailwind quét cả `.md`, nên mỗi tên class viết trong tài
  liệu đều sinh ra một rule thật trong stylesheet production.)

## File Structure

| Tệp | Trách nhiệm |
|---|---|
| `src/components/chat/chat-shell.tsx` (**tạo mới**) | Client component. Giữ đúng một state `isDrawerOpen`. Render thanh bên, nền mờ, và nút hamburger. Không biết gì về nội dung thanh bên. |
| `src/app/chat/layout.tsx` (**sửa**) | Đổi `<ChatSidebar>` thành `<ChatShell>`. Không đổi gì khác. |
| `src/components/chat/chat-sidebar.tsx` (**sửa**) | Nhận `isDrawerOpen` + `onCloseDrawer` qua props. Thêm class `max-sm:` cho thẻ `<aside>`. Nút `PanelLeft` đổi nghĩa khi ngăn kéo mở. |
| `src/components/chat/sidebar-chat-item.tsx` (**sửa**) | Nút "..." của mỗi hàng phải hiện sẵn trên thiết bị cảm ứng, và hàng cao 44px ở tầng này. |
| `AGENTS.md` (**sửa**) | Ghi lại quy ước ba tầng, vì trước đây dự án chưa có quy ước responsive nào. |

## Hai thứ đổi CSS không giải quyết được (spec §6)

Tìm ra trong lúc lập kế hoạch này, sau đó bổ sung ngược vào spec. Cả hai đều **bắt buộc** phải xử lý, nếu không ngăn kéo mở ra sẽ vô dụng:

1. **Ngăn kéo mở ra sẽ RỖNG nếu chỉ đổi CSS.** Nút "Cuộc trò chuyện mới", ô tìm kiếm và cả danh sách đoạn chat đều bị chặn bởi `isCollapsed` trong JSX (`chat-sidebar.tsx` dòng 276, 315, 326). Ở 375px thì `isCollapsed` luôn là `true` vì 375 < 1024. Cách xử lý ở Task 1: dẫn xuất `isCompact = isCollapsed && !isDrawerOpen` và dùng nó ở chỗ render. Không cần media query nào, vì **ngăn kéo chỉ mở được ở tầng ≤639px** — nên "ngăn kéo đang mở" tự nó đã là tín hiệu "đang ở điện thoại và phải hiện đầy đủ".

2. **Nút "..." của mỗi đoạn chat không bấm được trên điện thoại.** Nó là `opacity-0 group-hover:opacity-100` (`sidebar-chat-item.tsx:167`) — màn hình cảm ứng không có hover, nên đổi tên / ghim / xoá đoạn chat là **không thể chạm tới**. Xử lý ở Task 3.

---

### Task 1: Thanh bên thành ngăn kéo mở/đóng được bằng chuột

**Files:**
- Create: `src/components/chat/chat-shell.tsx`
- Modify: `src/app/chat/layout.tsx`
- Modify: `src/components/chat/chat-sidebar.tsx`

**Interfaces:**
- Consumes: `ChatSession` từ `./sidebar-chat-item`; `ChatSidebar` (default export) từ `./chat-sidebar`.
- Produces:
  - `ChatShell` (default export) nhận `{ initialSessions: ChatSession[] }`.
  - `ChatSidebarProps` mở rộng thành `{ initialSessions: ChatSession[]; isDrawerOpen: boolean; onCloseDrawer: () => void }`. Cả hai props mới là **bắt buộc**, không optional — để TypeScript bắt lỗi nếu có chỗ nào render `ChatSidebar` mà quên truyền.

- [ ] **Bước 1: Tạo `src/components/chat/chat-shell.tsx`**

```tsx
"use client";

import { useCallback, useState } from "react";
import { PanelLeft } from "lucide-react";
import ChatSidebar from "./chat-sidebar";
import type { ChatSession } from "./sidebar-chat-item";

interface ChatShellProps {
  initialSessions: ChatSession[];
}

/**
 * Giữ trạng thái đóng/mở của ngăn kéo ở tầng ≤639px.
 *
 * Phải là một component riêng vì `chat/layout.tsx` là server component nên
 * không giữ state được, còn nút mở ngăn kéo thì bắt buộc phải nằm NGOÀI thanh
 * bên: nút đóng/mở sẵn có nằm bên trong thanh bên, nên khi thanh bên trượt ra
 * ngoài màn hình thì nút mở nó cũng biến mất theo và người dùng bị kẹt.
 */
export default function ChatShell({ initialSessions }: ChatShellProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);

  return (
    <>
      <ChatSidebar
        initialSessions={initialSessions}
        isDrawerOpen={isDrawerOpen}
        onCloseDrawer={closeDrawer}
      />

      {/* Nền mờ: z-40 nằm trên ChatMenu (z-30) nên nút "⋮" không đè lên ngăn
          kéo đang mở, nhưng vẫn dưới lightbox (z-100) và hộp thoại (z-150). */}
      {isDrawerOpen && (
        <div
          className="sm:hidden fixed inset-0 z-40 bg-black/50 animate-fade-in"
          onClick={closeDrawer}
          aria-hidden="true"
        />
      )}

      {/* `fixed` chứ không `absolute` trong <main>: ở tầng này thanh bên đã ra
          khỏi bố cục nên <main> chiếm trọn khung nhìn — hai cách cho ra đúng
          cùng một vị trí, mà `fixed` thì không phải chuyển <main> thành client
          component. 44px là mức tối thiểu bấm không trượt trên cảm ứng. */}
      <button
        type="button"
        onClick={() => setIsDrawerOpen(true)}
        className="sm:hidden fixed top-3 left-3 z-30 h-11 w-11 flex items-center justify-center rounded-full border transition-colors cursor-pointer"
        style={{ borderColor: "var(--nc-divider)", color: "var(--nc-msg-text)" }}
        title="Danh sách cuộc trò chuyện"
        aria-label="Mở danh sách cuộc trò chuyện"
      >
        <PanelLeft className="h-[18px] w-[18px]" />
      </button>
    </>
  );
}
```

Ghi chú về icon: dùng `PanelLeft` chứ không phải `Menu` ba gạch. Spec gọi nó là "nút hamburger" theo vai trò, không phải theo hình. `PanelLeft` là icon dự án đang dùng cho đúng hành động này ("hiện thanh bên"), nên giữ chung một từ vựng icon.

- [ ] **Bước 2: Nối vào `src/app/chat/layout.tsx`**

Đổi dòng import:

```tsx
import ChatShell from "@/components/chat/chat-shell";
```

(xoá dòng `import ChatSidebar from "@/components/chat/chat-sidebar";`)

Và đổi khối render thanh bên:

```tsx
        {/* Sidebar + nút mở ngăn kéo ở tầng điện thoại */}
        <ChatShell initialSessions={sessions} />
```

Không đụng vào `<main>` và comment dài phía trên nó.

- [ ] **Bước 3: Cho `ChatSidebar` nhận props mới**

Trong `src/components/chat/chat-sidebar.tsx`, sửa interface (khoảng dòng 24):

```tsx
interface ChatSidebarProps {
  initialSessions: ChatSession[];
  isDrawerOpen: boolean;
  onCloseDrawer: () => void;
}
```

Và chữ ký hàm (khoảng dòng 53):

```tsx
export default function ChatSidebar({ initialSessions, isDrawerOpen, onCloseDrawer }: ChatSidebarProps) {
```

- [ ] **Bước 4: Dẫn xuất `isCompact` và dùng nó ở chỗ render**

Thêm ngay trước comment `// ── Render ──` (khoảng dòng 218):

```tsx
  // "Thu về dạng icon" và "ngăn kéo đang mở" là hai chuyện khác nhau: ở 375px
  // thì isCollapsed luôn true (375 < 1024), nên nếu render theo isCollapsed thì
  // ngăn kéo mở ra sẽ RỖNG — không danh sách, không tìm kiếm, không nút tạo mới.
  //
  // Ngăn kéo chỉ mở được ở tầng ≤639px, nên "đang mở" tự nó đã là tín hiệu
  // "đang ở điện thoại và phải hiện đầy đủ". Không cần media query thứ hai.
  const isCompact = isCollapsed && !isDrawerOpen;
```

Rồi thay `isCollapsed` bằng `isCompact` ở **đúng sáu chỗ render** sau (giữ nguyên mọi chỗ khác):

| Dòng hiện tại | Nội dung |
|---|---|
| 223 | `width: isCollapsed ? COLLAPSED_WIDTH : SIDEBAR_WIDTH,` |
| 232 | `isCollapsed ? "justify-center flex-col" : "justify-between"` |
| 235 | `{!isCollapsed && (` — khối logo |
| 276 | `{!isCollapsed && (` — khối "Cuộc trò chuyện mới" + tìm kiếm |
| 315 | `{!isCollapsed && (` — nhãn "Gần đây" |
| 326 | `{isCollapsed ? null : filteredSessions.length === 0 ? (` |
| 424 | `{isCollapsed ? (` — khối tài khoản |

**Không đổi** dòng 63 (`useState`), 95 (comment), 103 (`setIsCollapsed` trong effect), 113–120 (`toggleCollapse`). Đó là logic tầng máy tính.

- [ ] **Bước 5: Thẻ `<aside>` thành ngăn kéo bằng CSS**

Thay khối `<aside>` mở đầu (dòng 219–228) bằng:

```tsx
    <aside
      // Tầng ≤639px do CSS quyết định chứ không phải JavaScript: isCollapsed
      // khởi tạo false rồi mới sửa trong useEffect, nên nếu bố cục phụ thuộc nó
      // thì trên điện thoại sẽ thấy thanh bên co lại sau khi trang đã hiện.
      //
      // `!w-[300px]` phải có dấu `!`: chiều rộng đặt bằng inline style ngay bên
      // dưới, mà inline style thắng mọi class thường — chỉ !important mới ghi đè được.
      className={`h-full flex flex-col relative z-20 flex-shrink-0 border-r transition-all duration-300 max-sm:fixed max-sm:inset-y-0 max-sm:left-0 max-sm:z-50 max-sm:!w-[300px] ${
        isDrawerOpen ? "max-sm:translate-x-0" : "max-sm:-translate-x-full"
      }`}
      style={{
        width: isCompact ? COLLAPSED_WIDTH : SIDEBAR_WIDTH,
        backgroundColor: "var(--nc-sb-bg)",
        borderColor: "var(--nc-sb-border)",
        color: "var(--nc-sb-text)",
      }}
    >
```

Trượt bằng `translateX` chứ không bằng `width`: đổi chiều rộng thì nội dung bên trong bị ép lại và chữ nhảy suốt lúc trượt. `transition-all duration-300` sẵn có đã bao gồm `transform`, không cần thêm class transition nào.

- [ ] **Bước 6: Nút `PanelLeft` trong thanh bên đổi nghĩa khi ngăn kéo mở**

Sửa nút ở dòng 255–265:

```tsx
        <button
          // Cùng một nút, hai nghĩa tuỳ tầng: trên máy tính là "thu gọn/mở rộng
          // cột", trên điện thoại (ngăn kéo đang mở) là "đóng ngăn kéo". Cùng
          // một ý niệm "cất thanh bên đi" nên không cần icon thứ hai.
          //
          // Không cần kiểm tra chiều rộng màn hình: ngăn kéo chỉ mở được ở tầng
          // ≤639px, nên isDrawerOpen === true đã hàm ý đang ở điện thoại.
          onClick={isDrawerOpen ? onCloseDrawer : toggleCollapse}
          className="p-1.5 rounded-lg transition-colors cursor-pointer flex-shrink-0"
          style={{ color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          title={isDrawerOpen ? "Đóng" : isCompact ? "Mở rộng" : "Thu gọn"}
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>
```

- [ ] **Bước 7: Chạy lint**

```bash
npm run lint
```

Kỳ vọng: không lỗi, không cảnh báo mới. Nếu ESLint kêu `react-hooks/exhaustive-deps` ở đâu đó thì **sửa dependency array**, đừng thêm eslint-disable.

- [ ] **Bước 8: Kiểm bằng mắt**

Chạy `npm run dev`, mở `http://localhost:3000/chat`, đăng nhập, rồi:

1. **F12 → Ctrl+Shift+M → chọn iPhone 14 Pro (hoặc bất kỳ máy nào rộng 375–393px).** Tải lại trang.
2. Không thấy thanh bên. Thấy nút tròn ở góc trên bên trái.
3. Bấm nút đó: ngăn kéo trượt vào từ trái, **có** danh sách đoạn chat, ô tìm kiếm, nút "Cuộc trò chuyện mới", và khối tài khoản đầy đủ ở dưới. Nền phía sau mờ đi.
4. Bấm vào nền mờ: ngăn kéo trượt ra. Mở lại rồi bấm nút `PanelLeft` trong ngăn kéo: cũng đóng.
5. Dán vào Console, phải ra `false`:
   ```js
   document.documentElement.scrollWidth > document.documentElement.clientWidth
   ```
6. **Tắt chế độ điện thoại (Ctrl+Shift+M lần nữa), phóng cửa sổ ≥1024px.** Thanh bên phải trở lại y như cũ: 300px, thu gọn được bằng nút `PanelLeft`, và lựa chọn thu/mở vẫn nhớ sau khi tải lại trang. Không có nút tròn nào ở góc trái.
7. Kéo cửa sổ về khoảng 800px: thanh bên là dải 68px như trước, vẫn không có nút tròn.

- [ ] **Bước 9: Commit**

```bash
git add src/components/chat/chat-shell.tsx src/app/chat/layout.tsx src/components/chat/chat-sidebar.tsx && git commit -F - << 'EOF'
Turn the sidebar into a drawer on phone-sized screens

Below 640px the sidebar leaves the flex layout and slides in over the chat
instead, so the chat gets the whole 375px. The layout tier is pure CSS
(max-sm: variants) rather than a JS media query, because isCollapsed starts
false and is only corrected in an effect — on a phone that shrink is visible.

The open/closed state lives in a new client wrapper because the layout is a
server component, and because the button that opens the sidebar cannot live
inside the sidebar: it would slide off-screen along with it.

isCompact exists because isCollapsed is always true at 375px, so rendering
off it would have opened an empty drawer.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 2: Đóng bằng Escape và tự đóng khi chọn đoạn chat

**Files:**
- Modify: `src/components/chat/chat-shell.tsx`

**Interfaces:**
- Consumes: `isDrawerOpen`, `closeDrawer` đã có trong `ChatShell` từ Task 1.
- Produces: không đổi props ra ngoài.

Đây là hai trong bốn cách đóng mà spec yêu cầu (hai cách kia đã xong ở Task 1). Cách "chọn một đoạn chat" quan trọng nhất: chọn xong mà ngăn kéo vẫn che màn hình thì người dùng phải bấm thêm một lần nữa mới thấy thứ mình vừa chọn.

Không luồn prop `onNavigate` xuống `SidebarChatItem`: đường điều hướng có hai lối vào (`<Link>` trong mỗi hàng, và `router.push` của nút "Cuộc trò chuyện mới"), nên bắt ở `usePathname` gom được cả hai bằng một chỗ.

- [ ] **Bước 1: Thêm hai effect vào `chat-shell.tsx`**

Sửa import ở đầu tệp:

```tsx
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
```

Thêm ngay sau `const closeDrawer = ...`:

```tsx
  const pathname = usePathname();

  // Chọn xong một đoạn chat mà ngăn kéo vẫn che màn hình thì người dùng phải
  // bấm thêm một lần nữa mới thấy thứ mình vừa chọn.
  //
  // Bắt ở pathname thay vì luồn callback xuống từng hàng: điều hướng có hai lối
  // vào — <Link> trong mỗi hàng và router.push của nút "Cuộc trò chuyện mới" —
  // và pathname gom được cả hai.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- đóng ngăn kéo khi route đổi, không có nguồn tin nào khác báo việc này
    setIsDrawerOpen(false);
  }, [pathname]);

  // Escape đóng ngăn kéo, giống ChatMenu và các hộp thoại khác trong dự án.
  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen]);
```

Nếu ESLint **không** kêu ở effect thứ nhất thì xoá dòng `eslint-disable-next-line` đi — dự án không để lại disable thừa.

- [ ] **Bước 2: Chạy lint**

```bash
npm run lint
```

Kỳ vọng: không lỗi.

- [ ] **Bước 3: Kiểm bằng mắt**

Vẫn ở chế độ iPhone trong DevTools:

1. Mở ngăn kéo, bấm vào một đoạn chat trong danh sách. Ngăn kéo phải **tự đóng**, và nội dung đoạn chat đó hiện ra.
2. Mở ngăn kéo, bấm "Cuộc trò chuyện mới". Ngăn kéo cũng phải tự đóng.
3. Mở ngăn kéo, nhấn phím `Escape`. Phải đóng.
4. Tải lại trang khi đang ở trong một đoạn chat: ngăn kéo phải đóng sẵn, không tự bật ra.

- [ ] **Bước 4: Commit**

```bash
git add src/components/chat/chat-shell.tsx && git commit -F - << 'EOF'
Close the drawer on Escape and whenever the route changes

Picking a chat while the drawer still covers the screen means the user has to
tap a second time to see what they just chose.

Watching pathname rather than threading a callback down into each row: there
are two ways to navigate — the Link in every row and the router.push behind
"new chat" — and pathname catches both in one place.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 3: Bàn phím, vùng bấm 44px, và nút "..." trên cảm ứng

**Files:**
- Modify: `src/components/chat/chat-sidebar.tsx`
- Modify: `src/components/chat/sidebar-chat-item.tsx`

**Interfaces:**
- Consumes: `isDrawerOpen` trong `ChatSidebar` từ Task 1.
- Produces: không đổi props ra ngoài.

- [ ] **Bước 1: Ngăn kéo đóng thì không tab tới được**

Trong `chat-sidebar.tsx`, thêm `max-sm:visible` / `max-sm:invisible` vào đúng nhánh ternary đã tạo ở Task 1:

```tsx
      className={`h-full flex flex-col relative z-20 flex-shrink-0 border-r transition-all duration-300 max-sm:fixed max-sm:inset-y-0 max-sm:left-0 max-sm:z-50 max-sm:!w-[300px] ${
        isDrawerOpen ? "max-sm:translate-x-0 max-sm:visible" : "max-sm:-translate-x-full max-sm:invisible"
      }`}
```

Và nối thêm vào cuối comment sẵn có phía trên `className`:

```tsx
      // `invisible` chứ không phải `hidden` hay thuộc tính `inert`:
      // visibility:hidden gỡ phần tử khỏi thứ tự tab — một thanh bên nằm ngoài
      // màn hình mà vẫn nhận focus sẽ cuộn màn hình đi chỗ khác một cách khó
      // hiểu. `hidden` thì phá luôn hiệu ứng trượt, còn `inert` phải hỏi chiều
      // rộng màn hình bằng JavaScript. visibility đổi theo bước rời rạc ở CUỐI
      // transition, nên ngăn kéo vẫn trượt ra hết rồi mới biến mất.
```

- [ ] **Bước 2: Vùng bấm 44px trong ngăn kéo**

Ba chỗ trong `chat-sidebar.tsx`, chỉ thêm biến thể `max-sm:`, không đụng kích thước tầng máy tính:

Nút `PanelLeft` (dòng ~256, đã sửa ở Task 1) — thêm vào `className`:

```tsx
          className="p-1.5 rounded-lg transition-colors cursor-pointer flex-shrink-0 max-sm:h-11 max-sm:w-11 max-sm:flex max-sm:items-center max-sm:justify-center"
```

Nút "Cuộc trò chuyện mới" (dòng ~281) — đổi `h-9` thành `h-9 max-sm:h-11`:

```tsx
            className="w-full flex items-center gap-2 rounded-lg h-9 max-sm:h-11 px-2 text-[14px] transition-colors cursor-pointer disabled:opacity-50"
```

Hàng ô tìm kiếm (dòng ~298) — cùng cách:

```tsx
          <div className="flex items-center gap-2 rounded-lg h-9 max-sm:h-11 px-2">
```

- [ ] **Bước 3: Hàng đoạn chat cao 44px và nút "..." hiện sẵn trên cảm ứng**

Trong `sidebar-chat-item.tsx`, thẻ `<Link>` (dòng ~119) đổi `h-9` thành `h-9 max-sm:h-11`:

```tsx
        className={`group flex items-center gap-2 rounded-lg pl-2 pr-1 h-9 max-sm:h-11 text-[14px] transition-colors ${
          isDeleting ? "opacity-50 pointer-events-none" : ""
        }`}
```

Và nút "..." (dòng ~167) — đây là lỗi nặng nhất kế hoạch này tìm ra, không có trong spec:

```tsx
          // Trên màn hình cảm ứng KHÔNG có hover, nên `opacity-0
          // group-hover:opacity-100` làm nút này không bao giờ hiện ra — tức là
          // đổi tên, ghim và xoá đoạn chat đều không chạm tới được. Ở tầng ≤639px
          // nó phải hiện sẵn. Trên máy tính giữ nguyên nếp ẩn-hiện theo hover.
          className={`flex-shrink-0 p-1 rounded transition-opacity cursor-pointer max-sm:h-11 max-sm:w-11 max-sm:flex max-sm:items-center max-sm:justify-center max-sm:opacity-100 ${
            isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
```

- [ ] **Bước 4: Chạy lint**

```bash
npm run lint
```

Kỳ vọng: không lỗi.

- [ ] **Bước 5: Kiểm bằng mắt**

Ở chế độ iPhone:

1. Ngăn kéo đóng. Bấm vào ô nhập tin nhắn rồi nhấn `Tab` liên tục khoảng 15 lần. Focus **không** được nhảy vào thanh bên (dấu hiệu: màn hình bị cuộn ngang, hoặc viền focus biến mất khỏi vùng nhìn thấy).
2. Mở ngăn kéo. Mỗi hàng đoạn chat phải hiện sẵn nút "..." ở bên phải — không cần rê chuột. Bấm vào nó: menu Ghim / Đổi tên / Xoá mở ra.
3. Vẫn ở chế độ iPhone, đo bằng Console — mọi giá trị phải ≥44:
   ```js
   [...document.querySelectorAll('aside button, aside a')].map(el => Math.round(el.getBoundingClientRect().height))
   ```
   (Bỏ qua các phần tử cao 0 — chúng đang bị ẩn.)
4. **Ở ≥1024px**: nút "..." phải quay lại nếp ẩn, chỉ hiện khi rê chuột vào hàng; các hàng vẫn cao 36px như cũ.

- [ ] **Bước 6: Commit**

```bash
git add src/components/chat/chat-sidebar.tsx src/components/chat/sidebar-chat-item.tsx && git commit -F - << 'EOF'
Make the drawer reachable by finger and unreachable by Tab when closed

The per-chat "..." button was opacity-0 until hover. A touch screen has no
hover, so renaming, pinning and deleting a chat were simply unreachable on a
phone — the drawer would have opened onto a list you could only read.

Closed, the drawer now takes visibility:hidden so it drops out of the tab
order; an off-screen sidebar that still accepts focus scrolls the viewport
somewhere confusing. visibility flips at the end of the transition, so the
slide-out still plays.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 4: Kiểm cả ba tầng và ghi lại quy ước

**Files:**
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: toàn bộ ba task trên.
- Produces: không có code mới.

Trước task này, `src/components/chat/` có **đúng một** class breakpoint (`md:text-3xl` trong `chat-welcome.tsx`). Giờ có cả một tầng bố cục, và người tiếp theo cần biết nó tồn tại trước khi sửa thanh bên.

- [ ] **Bước 1: Build và test**

```bash
npm run build
```

Kỳ vọng: build xong, không lỗi. Cảnh báo `middleware` → `proxy` của Next 16 là **đã có từ trước**, không phải do task này.

```bash
npm test
```

Kỳ vọng: 13/13 pass. (Không test nào chạm vào các tệp này, nhưng chạy cho chắc.)

- [ ] **Bước 2: Kiểm lại một lượt ba tầng**

Không tin ba task trước đã kiểm rồi — đây là lượt duy nhất nhìn cả ba tầng liền nhau, và tầng máy tính là thứ dễ hỏng nhất khi thêm breakpoint mới.

| Chiều rộng | Phải thấy |
|---|---|
| 375px | Không thanh bên, có nút tròn góc trái, khung chat trọn màn hình, không tràn ngang |
| 800px | Dải 68px, **không** nút tròn, y như trước khi làm |
| 1280px | Thanh bên 300px đầy đủ, nút thu gọn hoạt động, lựa chọn còn nhớ sau khi tải lại |

Ở **cả ba**, chạy trong Console và phải ra `false`:

```js
document.documentElement.scrollWidth > document.documentElement.clientWidth
```

Và ở 375px kiểm cả hai màn hình, vì chúng đi hai nhánh render khác nhau:
- `/chat` (màn hình chào, chưa chọn đoạn chat nào) — nút tròn **phải** có, dù `ChatMenu` không hiện nút "⋮" ở đây.
- `/chat/<id>` đã có tin nhắn — nút tròn không đè lên tin nhắn nào; cuộn lên đầu để chắc chắn.

- [ ] **Bước 3: Ghi quy ước vào `AGENTS.md`**

Thêm vào cuối mục `# Conventions`:

```markdown
- Trang chat có **ba tầng bố cục**, và tầng hẹp nhất do CSS quyết định chứ không phải JavaScript: ≥1024px thanh bên nằm trong bố cục (300px, hoặc 68px nếu người dùng tự thu, nhớ trong `localStorage`); 640–1023px ép thu về 68px qua `NARROW_QUERY` trong `chat-sidebar.tsx`; ≤639px thanh bên rời khỏi bố cục thành ngăn kéo phủ lên, điều khiển bằng các class `max-sm:` và một state `isDrawerOpen` trong `chat-shell.tsx`. Đừng chuyển tầng ≤639px sang media query trong JS — `isCollapsed` khởi tạo `false` rồi mới sửa trong effect, nên bố cục phụ thuộc JS sẽ nhấp nháy sau khi trang đã hiện.
- `isCompact = isCollapsed && !isDrawerOpen` trong `chat-sidebar.tsx` là thứ quyết định render nội dung đầy hay gọn. Dùng thẳng `isCollapsed` ở JSX sẽ làm ngăn kéo mở ra rỗng, vì ở 375px thì `isCollapsed` luôn `true`.
```

- [ ] **Bước 4: Commit**

```bash
git add AGENTS.md && git commit -F - << 'EOF'
Write down the three layout tiers now that there are three

Before this branch the chat components had exactly one breakpoint class in
the whole directory, so there was no convention to copy. There is one now,
and the next person needs to know the narrow tier is deliberately CSS-only
before they reach for a JS media query.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

- [ ] **Bước 5: Mở pull request**

```bash
git push -u origin mobile-chat-layout
```

Rồi mở PR với mô tả nêu rõ: thiết kế này chưa ai kiểm trên điện thoại thật, mới chỉ kiểm bằng DevTools.

---

## Việc còn lại sau kế hoạch này

Ghi ra để không ai tưởng là việc dang dở:

- **`safe-area-inset`, PWA, thanh địa chỉ iOS tự ẩn** — spec cố ý để ngoài phạm vi. Chỉ làm sau khi có người mở thử trên máy thật.
- **Cử chỉ vuốt để mở ngăn kéo** — cố ý không làm, vì đụng vào cuộn ngang của khối code và bảng trong tin nhắn.
- **Kiểm trên điện thoại thật** — DevTools không mô phỏng thanh địa chỉ tự ẩn, bàn phím ảo đẩy màn hình, hay độ trễ khi chạm.
