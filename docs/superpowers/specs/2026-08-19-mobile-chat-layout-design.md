# Giao diện điện thoại cho trang chat

Ngày 19/08/2026. Trang `/chat` và `/chat/[id]` trên màn hình hẹp.

## Cảnh báo trước khi đọc: thiết kế này chưa ai kiểm bằng mắt

**Chưa từng có ai mở trang chat của NovaChat trên điện thoại thật** — kể cả chủ
dự án. Toàn bộ tài liệu này suy ra từ việc đọc code và đo bằng JavaScript trong
trình duyệt khi thu hẹp cửa sổ, không phải từ quan sát thiết bị thật.

Agent cũng không tự kiểm được: nó không đăng nhập được vào `/chat` và không được
phép nhập mật khẩu. Cách chủ dự án tự kiểm mà không cần điện thoại:

```
mở app trong Chrome → F12 → Ctrl+Shift+M → chọn iPhone
```

Vì vậy mọi con số trong tài liệu này là **giả thiết có căn cứ**, không phải kết
quả đo trên thiết bị. Bước kiểm sau khi làm xong là bắt buộc, không phải tuỳ chọn.

## Vấn đề

Ở 375px (iPhone tiêu chuẩn), thanh bên tự thu về dải 68px. Dải đó chiếm 18% chiều
ngang màn hình mà **không hiển thị được tên đoạn chat nào**: khi `isCollapsed`,
thanh bên chỉ còn nút đóng/mở ở trên và khối tài khoản ở dưới — không có nút
"Cuộc trò chuyện mới", không ô tìm kiếm, không danh sách (`chat-sidebar.tsx`,
comment ở khối "HÀNG: TRÒ CHUYỆN MỚI + TÌM KIẾM" nói rõ điều này).

Khung chat còn lại 307px. Đổi 68px lấy hai cái nút là một cái giá quá đắt trên
màn hình điện thoại.

## Đã đo, đừng đo lại

- Trang chủ và `/login` ở 375px: **không tràn ngang**. Chỉ trang chat cần sửa.
- Thanh bên **đã có** responsive, nhưng bằng media query trong JavaScript chứ
  không phải class Tailwind: `NARROW_QUERY = "(max-width: 1023px)"`
  (`chat-sidebar.tsx:34`). Dưới 1024px thì ép `isCollapsed`, trên thì trả về tuỳ
  chọn đã lưu trong `localStorage`.
- Popup cài đặt `w-64` trong thanh bên (`chat-sidebar.tsx:362`) **không tràn**:
  nó `absolute` nên thoát ra phủ lên khung chat, `12 + 256 = 268 < 375`. Đừng đi
  "sửa" nó.
- Toàn bộ `src/components/chat/` hiện có **đúng một** class breakpoint:
  `md:text-3xl` trong `chat-welcome.tsx`. Nghĩa là chưa có quy ước responsive nào
  để bắt chước — tài liệu này đặt ra quy ước đó.

## Thiết kế

### 1. Tầng thứ ba: ≤639px

Thêm một tầng bố cục dưới mốc `sm` của Tailwind (640px, giá trị mặc định — dự án
không sửa breakpoint trong `@theme`). Ở tầng này thanh bên thôi làm một cột trong
bố cục flex và trở thành **ngăn kéo phủ lên** (`fixed`, trượt ra ngoài màn hình
khi đóng). Khung chat lấy trọn 375px.

**Tầng 1024px giữ nguyên.** Ở máy tính bảng, dải 68px vẫn hợp lý vì màn hình đủ
rộng để khung chat không bị bóp. Không đụng vào logic `isCollapsed` sẵn có.

Ba tầng sau khi làm xong:

| Chiều rộng | Thanh bên |
|---|---|
| ≥1024px | 300px, hoặc 68px nếu người dùng tự thu — nằm trong bố cục |
| 640–1023px | 68px, ép thu — nằm trong bố cục |
| ≤639px | Ngăn kéo 300px phủ lên, mặc định đóng — **ngoài** bố cục |

### 2. Hành vi ngăn kéo

Rộng 300px — bằng `SIDEBAR_WIDTH` sẵn có, và ở tầng này **luôn** là 300px, không
bao giờ là dạng 68px. Đóng/mở bằng `transform: translateX`, không bằng `width`:
chiều rộng đổi thì nội dung bên trong bị ép lại và nhảy chữ suốt lúc trượt.

Khi mở, một lớp nền mờ phủ kín khung chat phía sau. Đóng ngăn kéo bằng **bốn**
cách: chạm nền mờ, bấm nút đóng trong ngăn kéo, phím `Escape`, hoặc chọn một
đoạn chat. Cách thứ tư quan trọng nhất: trên điện thoại, chọn đoạn chat xong mà
ngăn kéo vẫn che màn hình thì người dùng phải bấm thêm một lần nữa mới thấy thứ
mình vừa chọn.

"Nút đóng trong ngăn kéo" không phải nút mới: nút `PanelLeft` sẵn có ở đầu thanh
bên (`chat-sidebar.tsx:256`) đổi nghĩa ở tầng này — trên máy tính nó là "thu
gọn/mở rộng cột", trên điện thoại nó là "đóng ngăn kéo". Cùng một chỗ bấm, cùng
một ý niệm "cất thanh bên đi", nên không cần thêm icon thứ hai.

### 3. Nút hamburger phải nằm NGOÀI thanh bên

Nút đóng/mở hiện tại nằm **bên trong** thanh bên (`chat-sidebar.tsx:256`). Khi
thanh bên trượt ra ngoài màn hình, nút mở nó cũng biến mất theo — người dùng bị
kẹt, không còn đường về danh sách đoạn chat.

Nút mở ngăn kéo vì vậy phải nằm trong khung chat: `absolute top-3 left-3`, đối
xứng với `ChatMenu` đang ở `top-3 right-3` (`chat-menu.tsx:174`).

Nút này chỉ hiện ở tầng ≤639px, và phải hiện ở **mọi** route chat kể cả màn hình
chào `/chat`. Đây là chỗ nó khác `ChatMenu`: `ChatMenu` `return null` khi chưa
xác định được đoạn chat, nên màn hình chào không có nút "⋮". Hamburger không được
theo quy tắc đó — người mở app lần đầu rơi thẳng vào màn hình chào, và đó chính
là lúc họ cần đường vào danh sách nhất.

Khoảng trống phía trên đã có sẵn: khung cuộn tin nhắn dùng `mt-14` để tránh nút
"⋮" (`chat-messages.tsx`), và margin đó đẩy cả khung cuộn xuống chứ không riêng
tin nhắn đầu tiên, nên không tin nhắn nào chui lên dưới hamburger được. Con số
khớp vừa đúng: `top-3` (12px) cộng nút 44px bằng 56px, chính là `mt-14`. Nếu nút
cao hơn 44px thì phải nới `mt-14` theo.

### 4. State đóng/mở nâng lên một cấp

`chat/layout.tsx` là server component nên không giữ state được. Thêm một client
component nhỏ bọc thanh bên và nút hamburger, giữ đúng một biến `isDrawerOpen`.

Thanh bên nhận trạng thái đó qua props. **Không đụng vào logic `isCollapsed`
sẵn có** — hai thứ này độc lập: `isCollapsed` là "cột rộng hay hẹp" ở tầng máy
tính, `isDrawerOpen` là "ngăn kéo trong hay ngoài màn hình" ở tầng điện thoại.
Trộn chúng vào một biến là cách chắc chắn nhất để hỏng cả hai.

### 5. Tầng điện thoại phải đúng ngay từ khung hình đầu tiên

`isCollapsed` khởi tạo `false` và chỉ được sửa trong `useEffect` sau khi mount.
Trên điện thoại nghĩa là server render thanh bên 300px, rồi client thu nó về 68px
— mà thanh bên có `transition-all duration-300`, nên cú thu đó **nhìn thấy được**.

Đừng nhân bản lỗi đó cho tầng mới. Bố cục của tầng ≤639px phải do **CSS** quyết
định, không phải JavaScript: dùng biến thể `max-sm:` của Tailwind cho `fixed`,
`translate` và chiều rộng. JavaScript chỉ sở hữu đúng một thứ — ngăn kéo đang mở
hay đóng.

Có một chi tiết kỹ thuật phải ghi ra vì nó không hiển nhiên: chiều rộng thanh bên
hiện đặt bằng `style={{ width }}` nội tuyến, mà inline style thắng mọi class
thường. Class ghi đè nó phải có `!` (dạng `max-sm:!w-[300px]`) — `!important`
trong stylesheet thắng inline style không `!important`.

### 6. Hai thứ đổi CSS không giải quyết được

Tìm ra lúc lập kế hoạch triển khai, cả hai đều phải xử lý cùng đợt — thiếu một
trong hai thì ngăn kéo mở ra cũng vô dụng.

**Ngăn kéo sẽ rỗng.** Nút "Cuộc trò chuyện mới", ô tìm kiếm và danh sách đoạn
chat đều bị chặn bởi `isCollapsed` ngay trong JSX, mà ở 375px thì `isCollapsed`
luôn `true` (375 < 1024). Chiều rộng ép bằng CSS không mở khoá được nội dung.

Cách xử lý: dẫn xuất `isCompact = isCollapsed && !isDrawerOpen` và render theo
nó. Không cần media query thứ hai trong JavaScript, vì **ngăn kéo chỉ mở được ở
tầng ≤639px** — nên "đang mở" tự nó đã là tín hiệu "đang ở điện thoại".

**Nút "..." của mỗi đoạn chat không chạm tới được.** Nó là
`opacity-0 group-hover:opacity-100`. Màn hình cảm ứng không có hover, nên đổi
tên, ghim và xoá đoạn chat đều không bấm được — ngăn kéo mở ra một danh sách chỉ
đọc được chứ không làm gì được. Ở tầng này nút phải hiện sẵn.

### 7. Chạm và bàn phím

Mọi nút bấm ở tầng này tối thiểu **44px** mỗi chiều. Dưới mức đó thì bấm trượt
trên màn hình cảm ứng — và các nút icon hiện tại (`p-1.5` quanh icon 18px, tức
khoảng 30px) đang dưới mức đó.

Khi ngăn kéo đóng, nội dung bên trong nó **không được chạm tới bằng phím Tab**.
Một thanh bên nằm ngoài màn hình mà vẫn nhận focus sẽ cuộn màn hình đi chỗ khác
một cách khó hiểu. Ở tầng máy tính, thanh bên vẫn phải tab được như bình thường.

### 8. Thứ tự chồng lớp

Bảng z-index hiện có: tin nhắn (mặc định) < thanh bên `z-20` < `ChatMenu` `z-30`
< lightbox `z-[100]` < hộp thoại `z-[150]` < toast `z-[200]`.

Ngăn kéo và nền mờ phải cao hơn `ChatMenu` — nếu không, nút "⋮" nổi đè lên ngăn
kéo đang mở. Nhưng phải thấp hơn lightbox và hộp thoại, để chúng vẫn phủ được lên
trên. Khoảng `z-40`/`z-50` là chỗ trống dành cho việc này.

Lưu ý dropdown của `ChatMenu` dùng `z-40`/`z-50` **bên trong** một khối
`absolute z-30` — nó bị nhốt trong stacking context đó, nên không leo lên trên
ngăn kéo được. Đây là lý do `z-40` cho nền mờ là đủ.

## Ngoài phạm vi (cố ý)

- **Trang chủ và trang đăng nhập** — đã đo ở 375px, không tràn.
- **Tầng 1024px** — đang hoạt động đúng, không đụng.
- **`safe-area-inset`, PWA, thanh địa chỉ iOS tự ẩn** — đây là những thứ chỉ lộ
  ra khi thử trên thiết bị thật. Làm mù bây giờ là đoán. Để lại cho vòng sau,
  sau khi có người thật mở thử.
- **Cử chỉ vuốt để mở ngăn kéo** — nút hamburger là đủ. Vuốt-để-mở đụng vào cuộn
  ngang của khối code và bảng trong tin nhắn.

## Kiểm thế nào

Không có test tự động nào cho việc này. Vitest trong dự án chạy trên Node, không
có DOM, và bố cục là thứ phải nhìn mới biết.

Cách kiểm, theo bài học từ tính năng PDF (ba lỗi nặng nhất đều lọt qua
tsc/lint/build và chỉ lộ ra khi có người dùng thật) — **mỗi cách bắt được thứ hai
cách kia bỏ sót**:

1. **Nhìn ảnh**: Chrome F12 → Ctrl+Shift+M → iPhone. Xem cả màn hình chào, đoạn
   chat đã có tin nhắn, và lúc ngăn kéo mở.
2. **Đo toạ độ**: chạy trong console để bắt tràn ngang —
   `document.documentElement.scrollWidth > document.documentElement.clientWidth`
   phải là `false` ở mọi màn hình.
3. **Bấm thật**: mở ngăn kéo, chọn một đoạn chat, xác nhận ngăn kéo tự đóng và
   đúng đoạn chat đó hiện ra.

Và kiểm ở 1024px trở lên rằng **không có gì thay đổi** — đó là điều dễ hỏng nhất
khi thêm một tầng breakpoint mới.

## Bản vẽ

https://claude.ai/code/artifact/7b415bf5-d123-4401-88ee-10d45b8163d3

Ba khung 375×812: hiện trạng (dải 68px), đề xuất lúc đóng, đề xuất lúc mở. Bản vẽ
cố ý **không** có thanh trạng thái iOS giả — vẽ pin và sóng vào mockup làm người
xem tưởng đã có ai thử trên máy thật.
