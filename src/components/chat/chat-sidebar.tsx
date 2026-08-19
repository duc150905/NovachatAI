"use client";

import { useState, useTransition, useCallback, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createChatSession, deleteChatSession, renameChatSession, togglePinChatSession } from "@/app/chat/actions";
import { logout } from "@/app/(auth)/actions";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";
import SidebarChatItem, { type ChatSession } from "./sidebar-chat-item";
import {
  LogOut,
  Sparkles,
  Loader2,
  Settings,
  Search,
  Sun,
  Moon,
  Plus,
  PanelLeft,
} from "lucide-react";

interface ChatSidebarProps {
  initialSessions: ChatSession[];
  isDrawerOpen: boolean;
  onCloseDrawer: () => void;
}

const ACCENT = "#8B5CF6";

const COLLAPSED_WIDTH = 68;
const SIDEBAR_WIDTH = 300;
// Dưới ngưỡng này thì tự thu sidebar về dạng icon: vùng chat bị giới hạn ở
// max-w-3xl (768px), cộng 300px sidebar là ~1068px — hẹp hơn nữa thì khung chat
// bắt đầu bị bóp lại. 1024 là mốc quy ước gần nhất.
const NARROW_QUERY = "(max-width: 1023px)";
const ACCENT_GRADIENT = "linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)";
// Logo lấy đúng gradient của landing page (purple-500 -> blue-500, chéo lên)
// để hai màn hình nhìn là cùng một thương hiệu.
const LOGO_GRADIENT = "linear-gradient(to top right, #a855f7, #3b82f6)";

// Helper: apply theme to <html>
function applyTheme(theme: "light" | "dark") {
  const root = window.document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
    root.classList.remove("light");
  } else {
    root.classList.remove("dark");
    root.classList.add("light");
  }
  localStorage.setItem("theme", theme);
}

export default function ChatSidebar({ initialSessions, isDrawerOpen, onCloseDrawer }: ChatSidebarProps) {
  const params = useParams();
  const router = useRouter();
  const activeChatId = params.chatId as string;

  const [sessions, setSessions] = useState<ChatSession[]>(initialSessions);
  const [isPending, startTransition] = useTransition();
  const [creatingId, setCreatingId] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [isNarrow, setIsNarrow] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [user, setUser] = useState<User | null>(null);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showThemeSubmenu, setShowThemeSubmenu] = useState<boolean>(false);
  const [currentTheme, setCurrentTheme] = useState<"light" | "dark">("dark");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  // Chỉ một menu "..." được mở tại một thời điểm, nên giữ ở đây thay vì để mỗi
  // hàng tự quản lý state riêng.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // ── Init ──────────────────────────────────────────────
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setUser(user);
    });

    const saved = (localStorage.getItem("theme") as "light" | "dark") || "dark";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- khôi phục theme đã lưu khi mount
    setCurrentTheme(saved);
    applyTheme(saved);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- đồng bộ khi server trả danh sách mới
    setSessions(initialSessions);
  }, [initialSessions]);

  // Nguồn quyết định duy nhất cho isCollapsed lúc tải trang và mỗi lần vượt
  // ngưỡng: màn hình hẹp thì ép thu lại, rộng trở lại thì trả về đúng tuỳ chọn
  // người dùng đã lưu.
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);

    const apply = (narrow: boolean) => {
      setIsNarrow(narrow);
      setIsCollapsed(narrow || localStorage.getItem("sidebar_collapsed") === "true");
    };

    apply(mq.matches);
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // ── Handlers ──────────────────────────────────────────
  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      // Mở tạm lúc màn hình hẹp thì không ghi đè tuỳ chọn của người dùng: nếu ghi,
      // chỉ cần thu nhỏ cửa sổ một lần là mất luôn lựa chọn họ đặt trên màn hình rộng.
      if (!isNarrow) localStorage.setItem("sidebar_collapsed", String(next));
      return next;
    });
  }, [isNarrow]);

  // Mọi lối điều hướng ra khỏi thanh bên đều phải đóng ngăn kéo: chọn xong mà
  // ngăn kéo vẫn che màn hình thì người dùng phải bấm thêm một lần nữa mới thấy
  // thứ mình vừa chọn. Ở tầng máy tính onCloseDrawer là no-op vì ngăn kéo vốn
  // đã đóng, nên không cần rẽ nhánh theo chiều rộng màn hình.
  const handleNewChat = useCallback(() => {
    if (creatingId || isPending) return;
    onCloseDrawer();
    setCreatingId(true);
    startTransition(async () => {
      try {
        const newId = await createChatSession();
        setSessions((prev) => [
          { id: newId, userId: "", title: "Cuộc trò chuyện mới", pinned: false, createdAt: new Date() },
          ...prev,
        ]);
        router.push(`/chat/${newId}`);
        router.refresh();
      } catch (err) {
        console.error("Lỗi tạo chat:", err);
      } finally {
        setCreatingId(false);
      }
    });
  }, [creatingId, isPending, router, onCloseDrawer]);

  const handleDeleteChat = useCallback(
    (chatId: string) => {
      if (!confirm("Xóa cuộc trò chuyện này?")) return;
      setDeletingId(chatId);
      startTransition(async () => {
        try {
          await deleteChatSession(chatId);
          setSessions((prev) => prev.filter((s) => s.id !== chatId));
          if (activeChatId === chatId) router.push("/chat");
        } catch (err) {
          console.error("Lỗi xóa chat:", err);
        } finally {
          setDeletingId(null);
        }
      });
    },
    [activeChatId, router]
  );

  const handleStartRename = useCallback((session: ChatSession) => {
    setEditingId(session.id);
    setEditValue(session.title);
  }, []);

  const handleConfirmRename = useCallback(
    (chatId: string) => {
      const title = editValue.trim();
      setEditingId(null);
      if (!title) return;
      setSessions((prev) => prev.map((s) => (s.id === chatId ? { ...s, title } : s)));
      startTransition(async () => {
        try {
          await renameChatSession(chatId, title);
        } catch (err) {
          console.error("Lỗi đổi tên chat:", err);
        }
      });
    },
    [editValue]
  );

  const handleTogglePin = useCallback((session: ChatSession) => {
    const nextPinned = !session.pinned;
    setSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, pinned: nextPinned } : s)));
    startTransition(async () => {
      try {
        await togglePinChatSession(session.id, nextPinned);
      } catch (err) {
        console.error("Lỗi ghim chat:", err);
      }
    });
  }, []);

  const handleThemeChange = useCallback((theme: "light" | "dark") => {
    setCurrentTheme(theme);
    applyTheme(theme);
    setShowThemeSubmenu(false);
    setShowSettings(false);
  }, []);

  const handleLogout = useCallback(() => {
    if (confirm("Bạn muốn đăng xuất chứ?")) logout();
  }, []);

  // Danh sách phẳng: chat đã ghim tự nổi lên đầu nhờ orderBy trong
  // getChatSessions(), không cần tách mục riêng.
  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const fullName =
    user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Người dùng";
  const email = user?.email || "";
  const initialLetter = fullName.charAt(0).toUpperCase();

  // "Thu về dạng icon" và "ngăn kéo đang mở" là hai chuyện khác nhau: ở 375px
  // thì isCollapsed luôn true (375 < 1024), nên nếu render theo isCollapsed thì
  // ngăn kéo mở ra sẽ RỖNG — không danh sách, không tìm kiếm, không nút tạo mới.
  //
  // Ngăn kéo chỉ mở được ở tầng ≤639px, nên "đang mở" tự nó đã là tín hiệu
  // "đang ở điện thoại và phải hiện đầy đủ". Không cần media query thứ hai.
  const isCompact = isCollapsed && !isDrawerOpen;

  // ── Render ────────────────────────────────────────────
  return (
    <aside
      // Tầng ≤639px do CSS quyết định chứ không phải JavaScript: isCollapsed
      // khởi tạo false rồi mới sửa trong useEffect, nên nếu bố cục phụ thuộc nó
      // thì trên điện thoại sẽ thấy thanh bên co lại sau khi trang đã hiện.
      //
      // `!w-[300px]` phải có dấu `!`: chiều rộng đặt bằng inline style ngay bên
      // dưới, mà inline style thắng mọi class thường — chỉ !important mới ghi
      // đè được.
      //
      // `invisible` chứ không phải `hidden` hay thuộc tính `inert`:
      // visibility:hidden gỡ phần tử khỏi thứ tự tab — một thanh bên nằm ngoài
      // màn hình mà vẫn nhận focus sẽ cuộn màn hình đi chỗ khác một cách khó
      // hiểu. `hidden` thì phá luôn hiệu ứng trượt, còn `inert` phải hỏi chiều
      // rộng màn hình bằng JavaScript. visibility đổi theo bước rời rạc ở CUỐI
      // transition, nên ngăn kéo vẫn trượt ra hết rồi mới biến mất.
      className={`h-full flex flex-col relative z-20 flex-shrink-0 border-r transition-all duration-300 max-sm:fixed max-sm:inset-y-0 max-sm:left-0 max-sm:z-50 max-sm:!w-[300px] ${
        isDrawerOpen
          ? "max-sm:translate-x-0 max-sm:visible"
          : "max-sm:-translate-x-full max-sm:invisible"
      }`}
      style={{
        width: isCompact ? COLLAPSED_WIDTH : SIDEBAR_WIDTH,
        backgroundColor: "var(--nc-sb-bg)",
        borderColor: "var(--nc-sb-border)",
        color: "var(--nc-sb-text)",
      }}
    >
      {/* ── HEADER ── */}
      <div
        className={`flex items-center gap-2 px-2 py-3 ${
          isCompact ? "justify-center flex-col" : "justify-between"
        }`}
      >
        {!isCompact && (
          <Link href="/chat" onClick={onCloseDrawer} className="flex items-center gap-2 flex-1 min-w-0 pl-1">
            <div
              className="h-8 w-8 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{
                backgroundImage: LOGO_GRADIENT,
                boxShadow: "0 8px 16px -6px rgba(168,85,247,.45)",
              }}
            >
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            {/* Chữ ngắn nên gradient trắng -> xám của landing page chỉ đọc được
                như "chữ mờ dần", không như hiệu ứng chuyển sắc — bỏ gradient,
                dùng màu đặc để rõ và sáng nhất trên nền tối. */}
            <span className="font-bold text-[15px] truncate" style={{ color: "var(--nc-sb-text)" }}>
              Novachat AI
            </span>
          </Link>
        )}

        <button
          // Cùng một nút, hai nghĩa tuỳ tầng: trên máy tính là "thu gọn/mở rộng
          // cột", trên điện thoại (ngăn kéo đang mở) là "đóng ngăn kéo". Cùng
          // một ý niệm "cất thanh bên đi" nên không cần icon thứ hai.
          //
          // Không cần kiểm tra chiều rộng màn hình: ngăn kéo chỉ mở được ở tầng
          // ≤639px, nên isDrawerOpen === true đã hàm ý đang ở điện thoại.
          onClick={isDrawerOpen ? onCloseDrawer : toggleCollapse}
          className="p-1.5 rounded-lg transition-colors cursor-pointer flex-shrink-0 max-sm:h-11 max-sm:w-11 max-sm:flex max-sm:items-center max-sm:justify-center"
          // Cùng --nc-msg-text với icon `+` và kính lúp ngay bên dưới; trước đây
          // còn sót lại --nc-sb-muted nên nhìn mờ hơn hẳn các icon khác.
          style={{ color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          title={isDrawerOpen ? "Đóng" : isCompact ? "Mở rộng" : "Thu gọn"}
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* ── HÀNG: TRÒ CHUYỆN MỚI + TÌM KIẾM ── */}
      {/* Lúc thu gọn, thanh bên chỉ còn đúng nút đóng/mở ở trên và khối tài
          khoản ở dưới — không "Cuộc trò chuyện mới", không tìm kiếm, không danh
          sách đoạn chat. Vì cả khối này biến mất khi thu gọn nên bên trong không
          cần nhánh isCollapsed nào nữa: trước đây nút mới có biến thể chỉ-icon
          và ô tìm kiếm có biến thể "bấm để mở rộng rồi focus", cả hai giờ là mã
          chết nên gỡ luôn thay vì để lại. */}
      {!isCompact && (
        <div className="px-2 pb-2 space-y-0.5">
          <button
            onClick={handleNewChat}
            disabled={creatingId || isPending}
            className="w-full flex items-center gap-2 rounded-lg h-9 max-sm:h-11 px-2 text-[14px] transition-colors cursor-pointer disabled:opacity-50"
            style={{ color: "var(--nc-msg-text)" }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
            title="Cuộc trò chuyện mới"
          >
            {creatingId ? (
              <Loader2
                className="h-4 w-4 animate-spin flex-shrink-0"
                style={{ color: "var(--nc-msg-text)" }}
              />
            ) : (
              <Plus className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-msg-text)" }} />
            )}
            <span>Cuộc trò chuyện mới</span>
          </button>

          <div className="flex items-center gap-2 rounded-lg h-9 max-sm:h-11 px-2">
            <Search className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-msg-text)" }} />
            <input
              id="sidebar-search"
              type="text"
              placeholder="Tìm kiếm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 bg-transparent border-0 outline-none text-[14px] focus:ring-0 min-w-0"
              style={{ color: "var(--nc-msg-text)" }}
            />
          </div>
        </div>
      )}

      {/* ── DANH SÁCH CHAT ── */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {!isCompact && (
          <p className="text-[12px] px-2 pt-3 pb-1.5" style={{ color: "var(--nc-sb-muted)" }}>
            Gần đây
          </p>
        )}

        {/* Lúc thu gọn thì KHÔNG liệt kê đoạn chat nữa.
            Trước đây chỗ này hiện tối đa 8 icon, nhưng mọi icon đều giống hệt
            nhau nên nhìn vào không phân biệt được chat nào với chat nào — phải
            rê chuột từng cái đọc tooltip mới biết. Đổi lại nó chiếm gần hết
            chiều cao sidebar. Muốn chọn đoạn chat thì mở sidebar ra. */}
        {isCompact ? null : filteredSessions.length === 0 ? (
          <p className="text-[13px] text-center py-6 px-3" style={{ color: "var(--nc-sb-muted)" }}>
            {searchQuery ? "Không tìm thấy kết quả" : "Chưa có cuộc trò chuyện nào"}
          </p>
        ) : (
          <div className="space-y-0.5">
            {filteredSessions.map((session) => (
              <SidebarChatItem
                key={session.id}
                session={session}
                isActive={activeChatId === session.id}
                isDeleting={deletingId === session.id}
                isEditing={editingId === session.id}
                isMenuOpen={openMenuId === session.id}
                editValue={editValue}
                onEditValueChange={setEditValue}
                onConfirmRename={handleConfirmRename}
                onCancelRename={() => setEditingId(null)}
                onToggleMenu={setOpenMenuId}
                onStartRename={handleStartRename}
                onTogglePin={handleTogglePin}
                onDelete={handleDeleteChat}
                onNavigate={onCloseDrawer}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── SETTINGS POPOVER ── */}
      <div className="relative z-30 mt-auto">
        {showSettings && (
          <>
            <div
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => { setShowSettings(false); setShowThemeSubmenu(false); }}
            />
            <div className="absolute bottom-16 left-3 z-50 w-64 bg-nc-popup border border-nc-popup rounded-2xl p-1.5 shadow-2xl animate-scale-in text-nc-popup">
              {showThemeSubmenu ? (
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-nc-popup text-xs font-semibold text-nc-muted">
                    <button
                      onClick={() => setShowThemeSubmenu(false)}
                      className="hover:text-nc-sidebar cursor-pointer mr-1 text-base leading-none"
                    >←</button>
                    Chọn giao diện
                  </div>
                  {(["light", "dark"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => handleThemeChange(t)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left ${
                        currentTheme === t ? "font-semibold" : "text-nc-popup"
                      }`}
                      style={currentTheme === t ? { color: ACCENT } : undefined}
                    >
                      {t === "light" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                      <span>{t === "light" ? "Sáng" : "Tối"}</span>
                      {currentTheme === t && (
                        <span className="ml-auto text-xs" style={{ color: ACCENT }}>✓</span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-0.5">
                  <button
                    onClick={() => setShowThemeSubmenu(true)}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                  >
                    <div className="flex items-center gap-3">
                      {currentTheme === "light" ? (
                        <Sun className="h-4 w-4 text-nc-muted" />
                      ) : (
                        <Moon className="h-4 w-4 text-nc-muted" />
                      )}
                      <span>Giao diện</span>
                    </div>
                    <span className="text-xs text-nc-muted">
                      {currentTheme === "light" ? "Sáng" : "Tối"} ›
                    </span>
                  </button>

                  <div className="border-t border-nc-popup my-1" />

                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl text-red-500 hover:bg-red-500/10 transition cursor-pointer text-left"
                  >
                    <LogOut className="h-4 w-4 text-red-500" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── USER PROFILE ── */}
        {isCompact ? (
          <div className="p-2 flex justify-center border-t" style={{ borderColor: "var(--nc-sb-border)" }}>
            <button
              onClick={() => setShowSettings((prev) => !prev)}
              className="h-8 w-8 rounded-full flex items-center justify-center text-white font-medium text-[14px] cursor-pointer transition-all"
              style={{ backgroundImage: ACCENT_GRADIENT }}
              title={fullName}
            >
              {initialLetter}
            </button>
          </div>
        ) : (
          <div className="px-2 py-2 border-t" style={{ borderColor: "var(--nc-sb-border)" }}>
            <button
              onClick={() => setShowSettings((prev) => !prev)}
              className="w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors cursor-pointer text-left group"
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
            >
              <div
                className="h-8 w-8 rounded-full flex items-center justify-center text-white font-medium text-[14px] flex-shrink-0"
                style={{ backgroundImage: ACCENT_GRADIENT }}
              >
                {initialLetter}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium truncate" style={{ color: "var(--nc-sb-text)" }}>
                  {fullName}
                </p>
                {email && (
                  <p className="text-[12px] truncate" style={{ color: "var(--nc-sb-muted)" }}>
                    {email}
                  </p>
                )}
              </div>
              <Settings className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-sb-muted)" }} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
