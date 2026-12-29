# NovaChat: đường đi của từng chức năng

Cập nhật ngày 21/12/2026, dò từ code. Danh sách chức năng và giới hạn nằm ở
[chuc-nang.md](chuc-nang.md). Tệp này trả lời một câu: **giao diện gọi cái gì, và nơi được gọi xử lý
việc gì**.

Các đoạn code đã rút gọn. Số dòng trong link có thể lệch dần khi code thay đổi, lúc đó hãy tìm theo
tên hàm.

## Mục lục

- [Năm đường đi](#năm-đường-đi)
- [1. Tài khoản](#1-tài-khoản)
- [2. Chat với AI](#2-chat-với-ai)
- [3. Tệp đính kèm](#3-tệp-đính-kèm)
- [4. Quản lý đoạn chat](#4-quản-lý-đoạn-chat)
- [5. Chia sẻ và xuất tệp](#5-chia-sẻ-và-xuất-tệp)
- [6. Phân trang](#6-phân-trang)
- [7. Trang của chủ app và ghi lỗi](#7-trang-của-chủ-app-và-ghi-lỗi)
- [8. Không gọi server](#8-không-gọi-server)
- [Cách tự dò một nút bất kỳ](#cách-tự-dò-một-nút-bất-kỳ)

## Năm đường đi

| Đường | Dấu hiệu trong code | Dùng cho |
|---|---|---|
| **A. Route** | `"/api/..."` | Chat, xuất tệp, xem ảnh |
| **B. Server action** | `await tenHam(...)` trong component có `"use client"` | Gần như mọi nút bấm |
| **C. Lúc mở trang** | `await tenHam(...)` trong `page.tsx`, `layout.tsx` phía server | Tải dữ liệu ban đầu |
| **D. Thẳng tới Supabase** | `supabase.storage...` | Tải tệp lên |
| **E. Chỉ trong trình duyệt** | Không gọi server | Sáng/tối, sao chép, giọng nói |

Khi chạy bằng Docker, đường A, B, C đều qua Nginx trước:

```
Trình duyệt → Nginx → Next.js (proxy.ts) → trang, server action hoặc route → Supabase / AI
Trình duyệt → Supabase Storage                                              (đường D)
```

`proxy.ts` bỏ qua `/api` và `/share`. Chạy `npm run dev` thì không có Nginx.

## 1. Tài khoản

**Đăng nhập, đăng ký, quên mật khẩu, Google**: đường B,
[login/page.tsx](<../src/app/(auth)/login/page.tsx#L75>)

```tsx
const res = await signup(formData);                                  // đăng ký
const res = await login(formData);                                   // đăng nhập
await requestPasswordReset(email, window.location.origin);           // quên mật khẩu
await signInWithOAuthAction(provider, window.location.origin);       // Google
```

Vào [(auth)/actions.ts](<../src/app/(auth)/actions.ts>): gọi Supabase Auth, đặt cookie phiên.

**Quay về từ Google**: đường A. Giao diện không gọi, trình duyệt tự mở địa chỉ đó. Vào
[auth/callback/route.ts](../src/app/auth/callback/route.ts): đổi `code` lấy phiên, đặt cookie, chuyển
vào app. Chỉ trình duyệt đã bấm nút mới đổi được `code` (PKCE).

**Bấm link trong email**: cũng đường A, vào
[auth/confirm/route.ts](../src/app/auth/confirm/route.ts): kiểm `token_hash`, đặt cookie, chuyển vào
app. Trình duyệt nào mở cũng được.

**Đặt mật khẩu mới**: đường B, [reset-password/page.tsx](<../src/app/(auth)/reset-password/page.tsx#L37>)

```tsx
const res = await updatePassword(password);           // (auth)/actions.ts
```

**Trang tài khoản**: đường B,
[account-settings.tsx](../src/components/account/account-settings.tsx#L63)

```tsx
await changePassword(currentPassword, newPassword);   // (auth)/actions.ts: thử mật khẩu cũ rồi mới đổi
await saveCustomInstructions(instructions);           // settings-actions.ts: cắt độ dài, lưu lời dặn riêng
await deleteAllChatSessions();                        // chat/actions.ts: xoá mọi đoạn chat và tệp
await deleteAccount();                                // chat/actions.ts: xoá hết dữ liệu, xoá tài khoản
```

**Đăng xuất**: đường B, [chat-sidebar.tsx](../src/components/chat/chat-sidebar.tsx#L802)

```tsx
<ConfirmDialog onConfirm={logout} />                  // (auth)/actions.ts: xoá phiên, về /login
```

## 2. Chat với AI

Tất cả đi đường A, vào **một route duy nhất**. Khai báo một lần ở
[chat-client.tsx](../src/components/chat/chat-client.tsx#L101):

```tsx
const transport = new DefaultChatTransport({ api: "/api/chat", body: { chatId } });
const { sendMessage, regenerate, stop } = useChat({ transport });
```

Từ đó, mọi nút chỉ gọi hàm của `useChat`:

```tsx
sendMessage({ text }, { body: { tier } });                    // gửi tin
sendMessage({ text, files }, { body: { tier } });             // gửi kèm tệp
sendMessage({ text, messageId }, { body: { tier } });         // sửa tin cũ
regenerate({ messageId, body: { tier } });                    // tạo lại
<button onClick={stop} />                                     // dừng
```

Vào [api/chat/route.ts](../src/app/api/chat/route.ts): kiểm tra quyền và lượt, lưu tin, tìm web,
chuẩn bị tệp, gọi AI, gửi chữ về từng đoạn, lưu câu trả lời, đặt tiêu đề.

- **Đổi model và tìm web không có đường riêng.** Model đi kèm trong `tier`, còn route tự quyết định
  có tìm web không.
- **Nút dừng không gọi gì mới.** Trình duyệt chỉ ngắt kết nối, server vẫn nhận nốt câu trả lời rồi
  lưu.

**Tin đầu tiên của đoạn chat mới** đi B rồi mới tới A, [chat/page.tsx](../src/app/chat/page.tsx#L81):

```tsx
const chatId = await createChatSession();     // B: tạo đoạn chat trống
setPendingPrompt(chatId, promptText);         // cất tạm trong trình duyệt
router.push(`/chat/${chatId}`);               // sang trang mới, trang đó mới gửi tin (A)
```

**Thích / không thích**: đường B,
[use-message-feedback.ts](../src/hooks/use-message-feedback.ts#L102)

```tsx
retryOnce(() => setMessageFeedback(messageId, value, reason))
```

Vào [feedback-actions.ts](../src/app/chat/feedback-actions.ts): kiểm tra tin thuộc về mình rồi lưu
đánh giá.

## 3. Tệp đính kèm

**Tải lên**: đường D, không qua Next.js, [upload-attachment.ts](../src/lib/upload-attachment.ts#L70)

```tsx
await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file, ...);
```

Policy của Supabase kiểm tra quyền và mức 50 MB trong 24 giờ. Tải xong mới gọi `sendMessage`, và chỉ
gửi **đường dẫn** tệp.

**Xem ảnh, mở tệp**: đường A, [chat-message.tsx](../src/components/chat/chat-message.tsx#L327)

```tsx
<img src={att.url} />          // att.url = "/api/attachments/..."
```

Vào [api/attachments/route.ts](<../src/app/api/attachments/[...path]/route.ts>): xin link ký 60 giây
rồi chuyển hướng. Ở đây chính thẻ `<img>` tạo ra request.

**Danh sách tệp trong đoạn chat**: đường B,
[chat-files-dialog.tsx](../src/components/chat/chat-files-dialog.tsx#L104)

```tsx
getChatAttachments(chatId).then(setAttachments);      // chat/actions.ts: gom tệp trong các tin nhắn
```

## 4. Quản lý đoạn chat

Đường B, từ [chat-sidebar.tsx](../src/components/chat/chat-sidebar.tsx#L276) vào
[chat/actions.ts](../src/app/chat/actions.ts)

```tsx
const newId = await createChatSession();              // tạo
await renameChatSession(chatId, title);               // đổi tên, cắt 200 ký tự
await togglePinChatSession(session.id, nextPinned);   // ghim
await deleteChatSession(chatId);                      // xoá đoạn chat và tệp trên Storage
const results = await searchChats(query);             // tìm, đợi ngừng gõ 250ms mới gọi
```

Menu "⋮" trong đoạn chat ([chat-menu.tsx](../src/components/chat/chat-menu.tsx#L229)) gọi lại đúng ba
hàm đổi tên, ghim, xoá này.

## 5. Chia sẻ và xuất tệp

**Link công khai**: đường B, từ [chat-menu.tsx](../src/components/chat/chat-menu.tsx#L121) và
[public-links-dialog.tsx](../src/components/chat/public-links-dialog.tsx#L32) vào
[share-actions.ts](../src/app/chat/share-actions.ts)

```tsx
createSharedChat(session.id).then((id) => setShareUrl(`${origin}/share/${id}`));  // chụp bản sao
getSharedChats().then(setLinks);                                                  // liệt kê link
await deleteSharedChat(shareId);                                                  // xoá một link
await deleteAllSharedChats();                                                     // xoá hết
```

**Người khác mở link**: đường C, [share/page.tsx](<../src/app/share/[shareId]/page.tsx>) tự đọc
database, không cần đăng nhập.

**Xuất PDF, Word, Markdown**: đường A, [chat-menu.tsx](../src/components/chat/chat-menu.tsx#L182)

```tsx
const response = await fetch(`/api/chat/${session.id}/${format}`);   // format: pdf | docx | md
```

Vào [pdf/route.tsx](<../src/app/api/chat/[chatId]/pdf/route.tsx>),
[docx/route.ts](<../src/app/api/chat/[chatId]/docx/route.ts>) hoặc
[md/route.ts](<../src/app/api/chat/[chatId]/md/route.ts>): kiểm tra quyền, đọc tối đa 500 tin, tạo
tệp trả về.

## 6. Phân trang

| Lúc nào | Đường | Nơi gọi | Lệnh gọi |
|---|---|---|---|
| Mở trang, 40 đoạn chat đầu | C | [layout.tsx](../src/app/chat/layout.tsx#L42) | `getChatSessions()` |
| Cuộn xuống thanh bên | B | [chat-sidebar.tsx](../src/components/chat/chat-sidebar.tsx#L107) | `getChatSessions({ before })` |
| Mở đoạn chat, 200 tin cuối | C | [chat/[chatId]/page.tsx](<../src/app/chat/[chatId]/page.tsx#L24>) | `getChatMessages(chatId)` |
| Cuộn lên xem tin cũ | B | [use-older-messages.ts](../src/hooks/use-older-messages.ts#L98) | `getChatMessages(chatId, { before })` |

**Cùng một hàm nhưng đi hai đường.** Gọi từ `layout.tsx` hay `page.tsx` phía server thì chỉ là gọi hàm
bình thường. Gọi từ component có `"use client"` thì Next mới biến thành request `POST`.

## 7. Trang của chủ app và ghi lỗi

**Trang Phản hồi, trang Lỗi**: đường C

```tsx
const entries = await getFeedbackEntries();     // feedback/page.tsx → feedback-actions.ts
const groups  = await getErrorLogEntries();     // errors/page.tsx → error-log-actions.ts: dọn lỗi quá 30 ngày rồi gom nhóm
await markErrorsSeen();                         // đánh dấu đã xem
```

**Giao diện báo lỗi**: đường B, [report-error.ts](../src/lib/report-error.ts)

```tsx
void reportClientError({ context, message, stack, detail });   // app/actions.ts: ghi vào error_log
```

## 8. Không gọi server

Sáng/tối, thu gọn thanh bên, nhớ model đã chọn (đều lưu `localStorage`), sao chép, phím tắt, phóng to
ảnh. Nhập giọng nói dùng tính năng có sẵn của trình duyệt: app không gửi âm thanh về server của mình,
nhưng bản thân trình duyệt có thể gửi tới hãng của nó để nhận dạng.

## Cách tự dò một nút bất kỳ

1. Tìm chữ trên nút trong `src/components`, xem `onClick` gọi hàm nào.
2. Theo hàm đó tới dòng `await ...` hoặc `fetch(...)`.
3. Thấy `/api/...` thì mở `route.ts` theo đúng đường dẫn. Thấy tên hàm thì xem dòng `import` ở đầu
   tệp: import từ tệp `actions` là server action.
