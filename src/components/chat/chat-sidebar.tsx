"use client";

import { useState, useTransition, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createChatSession, deleteChatSession } from "@/app/chat/actions";
import { logout } from "@/app/(auth)/actions";
import {
  MessageSquare,
  Plus,
  Trash2,
  LogOut,
  Sparkles,
  Loader2,
  Settings,
} from "lucide-react";

interface ChatSession {
  id: string;
  userId: string;
  title: string;
  createdAt: Date;
}

interface ChatSidebarProps {
  initialSessions: ChatSession[];
}

export default function ChatSidebar({ initialSessions }: ChatSidebarProps) {
  const params = useParams();
  const router = useRouter();
  const activeChatId = params.chatId as string;
  const [sessions, setSessions] = useState<ChatSession[]>(initialSessions);
  const [isPending, startTransition] = useTransition();
  const [creatingId, setCreatingId] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Tạo một phiên chat mới
  const handleNewChat = useCallback(() => {
    if (creatingId || isPending) return;
    setCreatingId(true);
    startTransition(async () => {
      try {
        const newId = await createChatSession();
        // Cập nhật local state trước để UI phản hồi ngay lập tức
        setSessions((prev) => [
          {
            id: newId,
            userId: "",
            title: "Cuộc trò chuyện mới",
            createdAt: new Date(),
          },
          ...prev,
        ]);
        router.push(`/chat/${newId}`);
      } catch (err) {
        console.error("Lỗi khi tạo phòng chat mới:", err);
      } finally {
        setCreatingId(false);
      }
    });
  }, [creatingId, isPending, router]);

  // Xóa một phiên chat
  const handleDeleteChat = useCallback(
    (e: React.MouseEvent, chatId: string) => {
      e.preventDefault();
      e.stopPropagation();

      if (!confirm("Bạn có chắc chắn muốn xóa cuộc trò chuyện này không?"))
        return;

      setDeletingId(chatId);
      startTransition(async () => {
        try {
          await deleteChatSession(chatId);
          // Xóa khỏi local state ngay lập tức
          setSessions((prev) => prev.filter((s) => s.id !== chatId));
          // Nếu đang ở phòng chat bị xóa, chuyển hướng về trang chat chính
          if (activeChatId === chatId) {
            router.push("/chat");
          }
        } catch (err) {
          console.error("Lỗi khi xóa phòng chat:", err);
        } finally {
          setDeletingId(null);
        }
      });
    },
    [activeChatId, router]
  );

  // Đăng xuất tài khoản
  const handleLogout = useCallback(() => {
    if (confirm("Bạn muốn đăng xuất chứ?")) {
      logout();
    }
  }, []);

  return (
    <aside className="w-72 h-full border-r border-white/5 bg-[#07070b]/90 backdrop-blur-xl flex flex-col relative z-20 flex-shrink-0">
      {/* Header Logo */}
      <div className="p-5 flex items-center justify-between border-b border-white/5">
        <Link href="/chat" className="flex items-center gap-3 group">
          <div className="h-9 w-9 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-lg flex items-center justify-center shadow-lg shadow-purple-500/20 group-hover:scale-105 transition-transform">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="font-extrabold text-sm tracking-wide bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              NOVACHAT AI
            </h2>
            <span className="text-[10px] text-purple-400 font-semibold uppercase tracking-widest">
              v1.0.0
            </span>
          </div>
        </Link>
      </div>

      {/* New Chat Button */}
      <div className="p-4">
        <button
          onClick={handleNewChat}
          disabled={creatingId || isPending}
          className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-purple-600/20 to-blue-600/20 hover:from-purple-600/30 hover:to-blue-600/30 text-white font-medium rounded-xl py-2.5 text-sm border border-purple-500/20 hover:border-purple-500/40 active:scale-[0.98] cursor-pointer transition-all duration-200 disabled:opacity-50 disabled:pointer-events-none"
        >
          {creatingId ? (
            <Loader2 className="h-4 w-4 animate-spin text-purple-400" />
          ) : (
            <Plus className="h-4 w-4 text-purple-400" />
          )}
          Cuộc hội thoại mới
        </button>
      </div>

      {/* Chat History List */}
      <div className="flex-1 overflow-y-auto px-3 pb-2 space-y-0.5 scrollbar-thin scrollbar-thumb-white/5">
        {sessions.length > 0 && (
          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-3 py-2">
            Lịch sử trò chuyện
          </div>
        )}
        {sessions.length === 0 ? (
          <div className="text-center py-10 px-4">
            <MessageSquare className="h-8 w-8 text-slate-600 mx-auto mb-3" />
            <p className="text-xs text-slate-500">Chưa có cuộc trò chuyện nào.</p>
            <p className="text-xs text-slate-600 mt-1">Bấm nút trên để bắt đầu!</p>
          </div>
        ) : (
          sessions.map((session) => {
            const isActive = activeChatId === session.id;
            const isDeleting = deletingId === session.id;
            return (
              <Link
                key={session.id}
                href={`/chat/${session.id}`}
                className={`group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all duration-200 ${
                  isActive
                    ? "bg-gradient-to-r from-purple-500/15 to-blue-500/10 border border-purple-500/20 text-white"
                    : "hover:bg-white/5 text-slate-400 hover:text-slate-200 border border-transparent"
                } ${isDeleting ? "opacity-50 pointer-events-none" : ""}`}
              >
                <div className="flex items-center gap-2.5 overflow-hidden mr-2 flex-1">
                  <MessageSquare
                    className={`h-3.5 w-3.5 flex-shrink-0 ${
                      isActive ? "text-purple-400" : "text-slate-600 group-hover:text-slate-400"
                    }`}
                  />
                  <span className="truncate text-xs font-medium">{session.title}</span>
                </div>

                <button
                  onClick={(e) => handleDeleteChat(e, session.id)}
                  disabled={isDeleting}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-all cursor-pointer flex-shrink-0"
                  title="Xóa cuộc trò chuyện"
                >
                  {isDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </Link>
            );
          })
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="p-3 border-t border-white/5 space-y-1 bg-[#050508]/50">
        <button className="w-full flex items-center gap-3 px-3 py-2.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/5 text-xs transition-all cursor-pointer">
          <Settings className="h-4 w-4 text-slate-500" />
          <span>Cài đặt hệ thống</span>
        </button>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 text-red-400/80 hover:text-red-400 rounded-xl hover:bg-red-500/10 text-xs transition-all cursor-pointer"
        >
          <LogOut className="h-4 w-4 text-red-500/70" />
          <span>Đăng xuất</span>
        </button>
      </div>
    </aside>
  );
}
