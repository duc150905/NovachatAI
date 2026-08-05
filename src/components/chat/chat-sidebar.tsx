"use client";

import { useState, useTransition, useCallback, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createChatSession, deleteChatSession, renameChatSession, togglePinChatSession } from "@/app/chat/actions";
import { logout } from "@/app/(auth)/actions";
import { createClient } from "@/lib/supabase/client";
import {
  Trash2,
  LogOut,
  Sparkles,
  Loader2,
  Settings,
  Search,
  Sun,
  Moon,
  Plus,
  PencilLine,
  AlignJustify,
  MessageSquare,
  Pin,
  PinOff,
} from "lucide-react";

interface ChatSession {
  id: string;
  userId: string;
  title: string;
  pinned: boolean;
  createdAt: Date;
}

interface ChatSidebarProps {
  initialSessions: ChatSession[];
}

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
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [user, setUser] = useState<any>(null);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showThemeSubmenu, setShowThemeSubmenu] = useState<boolean>(false);
  const [currentTheme, setCurrentTheme] = useState<"light" | "dark">("dark");

  // ── Init ──────────────────────────────────────────────
  useEffect(() => {
    // 1. Fetch user
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setUser(user);
    });

    // 2. Restore collapse state
    const collapsed = localStorage.getItem("sidebar_collapsed") === "true";
    setIsCollapsed(collapsed);

    // 3. Restore theme (default: dark)
    const saved = (localStorage.getItem("theme") as "light" | "dark") || "dark";
    setCurrentTheme(saved);
    applyTheme(saved);
  }, []);

  useEffect(() => {
    setSessions(initialSessions);
  }, [initialSessions]);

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
    (e: React.MouseEvent, chatId: string) => {
      e.preventDefault();
      e.stopPropagation();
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

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const handleStartRename = useCallback((e: React.MouseEvent, session: ChatSession) => {
    e.preventDefault();
    e.stopPropagation();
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

  const handleTogglePin = useCallback((e: React.MouseEvent, session: ChatSession) => {
    e.preventDefault();
    e.stopPropagation();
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

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const pinnedSessions = filteredSessions.filter((s) => s.pinned);
  const unpinnedSessions = filteredSessions.filter((s) => !s.pinned);

  const fullName =
    user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Người dùng";
  const email = user?.email || "";
  const initialLetter = fullName.charAt(0).toUpperCase();

  const renderSessionItem = (session: ChatSession) => {
    const isActive = activeChatId === session.id;
    const isDeleting = deletingId === session.id;
    const isEditingThis = editingId === session.id;

    if (isEditingThis) {
      return (
        <div
          key={session.id}
          className="flex items-center gap-2 rounded-full px-3 py-2 bg-nc-sidebar-hover"
        >
          <input
            autoFocus
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleConfirmRename(session.id);
              if (e.key === "Escape") setEditingId(null);
            }}
            onBlur={() => handleConfirmRename(session.id)}
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[13px] text-nc-sidebar"
          />
        </div>
      );
    }

    return (
      <Link
        key={session.id}
        href={`/chat/${session.id}`}
        className={`group flex items-center justify-between rounded-full px-3 py-2.5 text-[13px] transition-colors ${
          isActive
            ? "bg-nc-sidebar-active text-nc-sidebar font-medium"
            : "text-nc-muted hover:bg-nc-sidebar-hover hover:text-nc-sidebar"
        } ${isDeleting ? "opacity-50 pointer-events-none" : ""}`}
      >
        <span className="truncate flex-1 pr-2">{session.title}</span>
        <div className="flex items-center gap-0.5 flex-shrink-0">
          <button
            onClick={(e) => handleTogglePin(e, session)}
            className="opacity-0 group-hover:opacity-100 p-1 rounded-full text-nc-muted hover:text-purple-500 transition-all cursor-pointer"
            title={session.pinned ? "Bỏ ghim" : "Ghim"}
          >
            {session.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={(e) => handleStartRename(e, session)}
            className="opacity-0 group-hover:opacity-100 p-1 rounded-full text-nc-muted hover:text-nc-sidebar transition-all cursor-pointer"
            title="Đổi tên"
          >
            <PencilLine className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={(e) => handleDeleteChat(e, session.id)}
            disabled={isDeleting}
            className="opacity-0 group-hover:opacity-100 p-1 rounded-full text-nc-muted hover:text-red-500 transition-all cursor-pointer"
            title="Xóa"
          >
            {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </Link>
    );
  };

  // ── Render ────────────────────────────────────────────
  return (
    <aside
      className={`h-full flex flex-col relative z-20 flex-shrink-0 transition-all duration-300 bg-nc-sidebar border-r border-nc-sidebar ${
        isCollapsed ? "w-[68px]" : "w-[272px]"
      }`}
    >
      {/* ── HEADER ── */}
      <div
        className={`flex items-center gap-2 px-3 py-3 ${
          isCollapsed ? "justify-center flex-col" : "justify-between"
        }`}
      >
        {/* Toggle collapse */}
        <button
          onClick={toggleCollapse}
          className="p-2 rounded-full text-nc-muted hover:bg-nc-sidebar-hover transition-colors cursor-pointer flex-shrink-0"
          title={isCollapsed ? "Mở rộng" : "Thu gọn"}
        >
          <AlignJustify className="h-5 w-5" />
        </button>

        {!isCollapsed && (
          <>
            {/* Logo + Brand */}
            <Link href="/chat" className="flex items-center gap-2 flex-1 min-w-0 group">
              <div className="h-8 w-8 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-lg flex items-center justify-center flex-shrink-0">
                <Sparkles className="h-4 w-4 text-white" />
              </div>
              <span className="font-bold text-[15px] text-nc-sidebar truncate">NovaChat</span>
            </Link>

            {/* New chat button */}
            <button
              onClick={handleNewChat}
              disabled={creatingId || isPending}
              className="p-2 rounded-full text-nc-muted hover:bg-nc-sidebar-hover transition-colors cursor-pointer flex-shrink-0 disabled:opacity-50"
              title="Cuộc trò chuyện mới"
            >
              {creatingId ? (
                <Loader2 className="h-5 w-5 animate-spin text-purple-500" />
              ) : (
                <PencilLine className="h-5 w-5" />
              )}
            </button>
          </>
        )}

        {/* Collapsed: new chat button */}
        {isCollapsed && (
          <button
            onClick={handleNewChat}
            disabled={creatingId || isPending}
            className="p-2 rounded-full text-nc-muted hover:bg-nc-sidebar-hover transition-colors cursor-pointer disabled:opacity-50"
            title="Cuộc trò chuyện mới"
          >
            {creatingId ? (
              <Loader2 className="h-5 w-5 animate-spin text-purple-500" />
            ) : (
              <PencilLine className="h-5 w-5" />
            )}
          </button>
        )}
      </div>

      {/* ── SEARCH ── */}
      {!isCollapsed ? (
        <div className="px-3 pb-3">
          <div className="flex items-center gap-2 bg-nc-sidebar-hover rounded-full px-4 py-2.5 hover:bg-nc-sidebar-active transition-colors">
            <Search className="h-4 w-4 text-nc-muted flex-shrink-0" />
            <input
              id="sidebar-search"
              type="text"
              placeholder="Tìm kiếm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 bg-transparent border-0 outline-none text-nc-sidebar text-sm focus:ring-0 placeholder-[color:var(--nc-sidebar-muted)] min-w-0"
            />
          </div>
        </div>
      ) : (
        <div className="px-2 pb-3 flex justify-center">
          <button
            onClick={() => {
              setIsCollapsed(false);
              setTimeout(() => document.getElementById("sidebar-search")?.focus(), 150);
            }}
            className="p-2 rounded-full text-nc-muted hover:bg-nc-sidebar-hover transition-colors cursor-pointer"
            title="Tìm kiếm"
          >
            <Search className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* ── RECENT CHATS ── */}
      <div
        className="flex-1 overflow-y-auto px-2 pb-2 border-t border-nc-sidebar"
        style={{ scrollbarWidth: "none" }}
      >
        {!isCollapsed && (
          <div className="px-3 py-2">
            <span className="text-[11px] font-semibold text-nc-muted uppercase tracking-widest">
              Gần đây
            </span>
          </div>
        )}

        {isCollapsed ? (
          /* Collapsed: show icon-only chat indicators */
          <div className="flex flex-col items-center gap-1 pt-2">
            {filteredSessions.slice(0, 8).map((session) => {
              const isActive = activeChatId === session.id;
              return (
                <Link
                  key={session.id}
                  href={`/chat/${session.id}`}
                  title={session.title}
                  className={`p-2 rounded-full transition-colors ${
                    isActive
                      ? "bg-nc-sidebar-active text-nc-sidebar"
                      : "text-nc-muted hover:bg-nc-sidebar-hover hover:text-nc-sidebar"
                  }`}
                >
                  <MessageSquare className="h-5 w-5" />
                </Link>
              );
            })}
          </div>
        ) : filteredSessions.length === 0 ? (
          <p className="text-[12px] text-nc-muted text-center py-6 px-3">
            {searchQuery ? "Không tìm thấy kết quả" : "Chưa có cuộc trò chuyện nào"}
          </p>
        ) : (
          <>
            {pinnedSessions.length > 0 && (
              <div className="px-3 pt-1 pb-1">
                <span className="text-[11px] font-semibold text-nc-muted uppercase tracking-widest">
                  Đã ghim
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {pinnedSessions.map((session) => renderSessionItem(session))}
            </div>
            {pinnedSessions.length > 0 && unpinnedSessions.length > 0 && (
              <div className="px-3 pt-3 pb-1">
                <span className="text-[11px] font-semibold text-nc-muted uppercase tracking-widest">
                  Khác
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {unpinnedSessions.map((session) => renderSessionItem(session))}
            </div>
          </>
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
                        currentTheme === t ? "text-blue-500 font-semibold" : "text-nc-popup"
                      }`}
                    >
                      {t === "light" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                      <span>{t === "light" ? "Sáng" : "Tối"}</span>
                      {currentTheme === t && <span className="ml-auto text-blue-500 text-xs">✓</span>}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {/* Theme toggle */}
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

                  {/* Logout */}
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
          <div className="p-2 flex justify-center border-t border-nc-sidebar">
            <button
              onClick={() => setShowSettings((prev) => !prev)}
              className="h-9 w-9 bg-purple-600 rounded-full flex items-center justify-center text-white font-bold text-sm shadow cursor-pointer hover:ring-2 hover:ring-purple-400/40 transition-all"
              title={fullName}
            >
              {initialLetter}
            </button>
          </div>
        ) : (
          <div className="px-3 py-2 border-t border-nc-sidebar">
            <button
              onClick={() => setShowSettings((prev) => !prev)}
              className="w-full flex items-center gap-3 rounded-full px-2 py-2 hover:bg-nc-sidebar-hover transition-colors cursor-pointer text-left group"
            >
              <div className="h-9 w-9 bg-purple-600 rounded-full flex items-center justify-center text-white font-bold text-sm flex-shrink-0 shadow">
                {initialLetter}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-nc-sidebar truncate">{fullName}</p>
                {email && <p className="text-[11px] text-nc-muted truncate">{email}</p>}
              </div>
              <Settings className="h-4 w-4 text-nc-muted group-hover:text-nc-sidebar flex-shrink-0 transition-colors" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
