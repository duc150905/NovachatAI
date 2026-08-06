"use client";

import { useState, useTransition, useCallback, useEffect, useRef } from "react";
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
  MessageSquare,
  Pin,
} from "lucide-react";

interface ChatSidebarProps {
  initialSessions: ChatSession[];
}

const ACCENT = "#8B5CF6";

const COLLAPSED_WIDTH = 68;
const DEFAULT_WIDTH = 272;
const MIN_WIDTH = 220;
const MAX_WIDTH = 460;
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

export default function ChatSidebar({ initialSessions }: ChatSidebarProps) {
  const params = useParams();
  const router = useRouter();
  const activeChatId = params.chatId as string;

  const [sessions, setSessions] = useState<ChatSession[]>(initialSessions);
  const [isPending, startTransition] = useTransition();
  const [creatingId, setCreatingId] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const asideRef = useRef<HTMLElement>(null);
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

    const collapsed = localStorage.getItem("sidebar_collapsed") === "true";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- khôi phục tuỳ chọn đã lưu khi mount
    setIsCollapsed(collapsed);

    const savedWidth = Number(localStorage.getItem("sidebar_width"));
    if (savedWidth >= MIN_WIDTH && savedWidth <= MAX_WIDTH) setSidebarWidth(savedWidth);

    const saved = (localStorage.getItem("theme") as "light" | "dark") || "dark";
    setCurrentTheme(saved);
    applyTheme(saved);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- đồng bộ khi server trả danh sách mới
    setSessions(initialSessions);
  }, [initialSessions]);

  // ── Kéo đổi độ rộng ───────────────────────────────────
  // Trong lúc kéo, ghi THẲNG vào DOM thay vì qua state: setState mỗi lần rê
  // chuột sẽ render lại toàn bộ danh sách chat hàng chục lần mỗi giây. Chỉ chốt
  // vào state một lần khi thả chuột.
  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = asideRef.current?.offsetWidth ?? DEFAULT_WIDTH;
    let latestWidth = startWidth;

    setIsResizing(true);
    // Chặn bôi đen chữ khi rê chuột ra ngoài sidebar.
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMouseMove = (ev: MouseEvent) => {
      latestWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + ev.clientX - startX));
      if (asideRef.current) asideRef.current.style.width = `${latestWidth}px`;
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setIsResizing(false);
      setSidebarWidth(latestWidth);
      localStorage.setItem("sidebar_width", String(latestWidth));
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, []);

  const resetWidth = useCallback(() => {
    setSidebarWidth(DEFAULT_WIDTH);
    if (asideRef.current) asideRef.current.style.width = `${DEFAULT_WIDTH}px`;
    localStorage.setItem("sidebar_width", String(DEFAULT_WIDTH));
  }, []);

  // ── Handlers ──────────────────────────────────────────
  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar_collapsed", String(next));
      return next;
    });
  }, []);

  const handleNewChat = useCallback(() => {
    if (creatingId || isPending) return;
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
  }, [creatingId, isPending, router]);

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

  // ── Render ────────────────────────────────────────────
  return (
    <aside
      ref={asideRef}
      className={`h-full flex flex-col relative z-20 flex-shrink-0 border-r ${
        // Tắt transition trong lúc kéo, nếu không mỗi khung hình lại chạy một
        // animation 300ms và thanh kéo bị trễ hẳn so với con trỏ.
        isResizing ? "" : "transition-all duration-300"
      }`}
      style={{
        // Trong lúc kéo thì để `undefined` — nhường quyền điều khiển độ rộng cho
        // thao tác ghi thẳng vào DOM. Nếu vẫn để React quản, một lần render vì lý
        // do khác (tin nhắn mới về, danh sách chat cập nhật) sẽ kéo tuột độ rộng
        // về giá trị state cũ ngay giữa lúc đang kéo.
        width: isCollapsed ? COLLAPSED_WIDTH : isResizing ? undefined : sidebarWidth,
        backgroundColor: "var(--nc-sb-bg)",
        borderColor: "var(--nc-sb-border)",
        color: "var(--nc-sb-text)",
      }}
    >
      {/* Tay kéo đổi độ rộng — dải mỏng bám mép phải. Ẩn khi đang thu gọn vì
          lúc đó độ rộng là cố định. */}
      {!isCollapsed && (
        <div
          onMouseDown={startResizing}
          onDoubleClick={resetWidth}
          className="absolute top-0 right-0 h-full w-1.5 translate-x-1/2 z-30 group"
          style={{ cursor: "col-resize" }}
          title="Kéo để đổi độ rộng — nhấp đúp để về mặc định"
        >
          {/* Chỉ hiện một vạch mờ theo màu viền khi rê chuột vào, không tô màu
              nhấn lúc đang kéo — con trỏ col-resize đã đủ cho biết đang kéo. */}
          <div
            className="h-full w-0.5 mx-auto transition-colors"
            style={{ backgroundColor: "transparent" }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-border)")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          />
        </div>
      )}

      {/* ── HEADER ── */}
      <div
        className={`flex items-center gap-2 px-2 py-3 ${
          isCollapsed ? "justify-center flex-col" : "justify-between"
        }`}
      >
        {!isCollapsed && (
          <Link href="/chat" className="flex items-center gap-2 flex-1 min-w-0 pl-1">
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
          onClick={toggleCollapse}
          className="p-1.5 rounded-lg transition-colors cursor-pointer flex-shrink-0"
          // Cùng --nc-msg-text với icon `+` và kính lúp ngay bên dưới; trước đây
          // còn sót lại --nc-sb-muted nên nhìn mờ hơn hẳn các icon khác.
          style={{ color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          title={isCollapsed ? "Mở rộng" : "Thu gọn"}
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* ── HÀNG: TRÒ CHUYỆN MỚI + TÌM KIẾM ── */}
      <div className="px-2 pb-2 space-y-0.5">
        <button
          onClick={handleNewChat}
          disabled={creatingId || isPending}
          className={`w-full flex items-center gap-2 rounded-lg h-9 text-[14px] transition-colors cursor-pointer disabled:opacity-50 ${
            isCollapsed ? "justify-center px-0" : "px-2"
          }`}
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
          {!isCollapsed && <span>Cuộc trò chuyện mới</span>}
        </button>

        {isCollapsed ? (
          <button
            onClick={() => {
              setIsCollapsed(false);
              localStorage.setItem("sidebar_collapsed", "false");
              setTimeout(() => document.getElementById("sidebar-search")?.focus(), 150);
            }}
            className="w-full flex items-center justify-center rounded-lg h-9 transition-colors cursor-pointer"
            style={{ color: "var(--nc-msg-text)" }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
            title="Tìm kiếm"
          >
            <Search className="h-4 w-4" />
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-lg h-9 px-2">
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
        )}
      </div>

      {/* ── DANH SÁCH CHAT ── */}
      <div className="flex-1 overflow-y-auto px-2 pb-2" style={{ scrollbarWidth: "none" }}>
        {!isCollapsed && (
          <p className="text-[12px] px-2 pt-3 pb-1.5" style={{ color: "var(--nc-sb-muted)" }}>
            Gần đây
          </p>
        )}

        {isCollapsed ? (
          <div className="flex flex-col items-center gap-0.5 pt-2">
            {filteredSessions.slice(0, 8).map((session) => {
              const isActive = activeChatId === session.id;
              const Icon = session.pinned ? Pin : MessageSquare;
              return (
                <Link
                  key={session.id}
                  href={`/chat/${session.id}`}
                  title={session.title}
                  className="p-2 rounded-lg transition-colors"
                  style={{
                    // Đồng bộ màu icon với nội dung chat, cùng lý do như hàng
                    // đầy đủ trong sidebar-chat-item.tsx.
                    color: "var(--nc-msg-text)",
                    backgroundColor: isActive ? "var(--nc-sb-hover)" : "transparent",
                  }}
                >
                  <Icon className="h-4 w-4" />
                </Link>
              );
            })}
          </div>
        ) : filteredSessions.length === 0 ? (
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
        {isCollapsed ? (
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
