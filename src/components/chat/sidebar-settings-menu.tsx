"use client";

import Link from "next/link";
import { AlertTriangle, ChartColumn, Link2, LogOut, MessageSquareHeart, Moon, Sun, User as UserIcon } from "lucide-react";
import { ACCENT } from "@/lib/brand";
import type { Theme } from "@/lib/theme";

/**
 * Menu bật lên từ khối tài khoản ở đáy thanh bên.
 *
 * Tách khỏi `chat-sidebar.tsx` vì tệp đó đã 922 dòng và mọi thay đổi về danh
 * sách đoạn chat, ô tìm kiếm hay khối tài khoản đều phải đi qua nó. Menu này
 * là phần LỚN NHẤT không dùng chung state với những phần kia: nó chỉ cần biết
 * đang mở hay đóng, giao diện nào đang chọn, và ai là chủ app.
 *
 * JSX bên trong giữ NGUYÊN VĂN khi chuyển sang đây — không đổi một class nào.
 * Đây là bước dọn dẹp, và một bước dọn dẹp làm đổi giao diện thì không còn là
 * dọn dẹp nữa.
 */
export default function SidebarSettingsMenu({
  onClose,
  showThemeSubmenu,
  setShowThemeSubmenu,
  currentTheme,
  onThemeChange,
  isOwner,
  unseenErrors,
  onCloseDrawer,
  onOpenPublicLinks,
  onLogout,
}: {
  onClose: () => void;
  showThemeSubmenu: boolean;
  setShowThemeSubmenu: (value: boolean) => void;
  currentTheme: Theme;
  onThemeChange: (theme: Theme) => void;
  isOwner: boolean;
  /** Số lần lỗi chủ app chưa xem. Luôn 0 với người khác. */
  unseenErrors: number;
  onCloseDrawer: () => void;
  onOpenPublicLinks: () => void;
  onLogout: () => void;
}) {
  return (
        <>
          <div
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => { onClose(); setShowThemeSubmenu(false); }}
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
                    onClick={() => onThemeChange(t)}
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
                {/* Trang tài khoản, KHÔNG phải hộp thoại: nó chứa form đổi mật
                    khẩu và một vùng xoá dữ liệu — quá nhiều thứ cho một popup
                    rộng 256px neo ở góc màn hình. Đóng ngăn kéo luôn, vì trên
                    điện thoại điều hướng xong mà ngăn kéo còn che thì phải bấm
                    thêm một lần nữa mới thấy trang vừa mở. */}
                <Link
                  href="/chat/account"
                  onClick={() => {
                    onClose();
                    onCloseDrawer();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                >
                  {/* KHÔNG dùng icon Settings ở đây: khối tài khoản dưới đáy
                      thanh bên đã dùng đúng icon đó, nên hai thứ khác nhau
                      lại mang cùng một hình. */}
                  <UserIcon className="h-4 w-4 text-nc-muted" />
                  <span>Tài khoản</span>
                </Link>

                {isOwner && (
                  <Link
                    href="/chat/feedback"
                    onClick={() => {
                      onClose();
                      onCloseDrawer();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                  >
                    <MessageSquareHeart className="h-4 w-4 text-nc-muted" />
                    <span>Phản hồi</span>
                  </Link>
                )}

                {isOwner && (
                  <Link
                    href="/chat/errors"
                    onClick={() => {
                      onClose();
                      onCloseDrawer();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                  >
                    <AlertTriangle className="h-4 w-4 text-nc-muted" />
                    <span>Lỗi</span>
                    {unseenErrors > 0 && (
                      <span className="ml-auto rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                        {unseenErrors > 99 ? "99+" : unseenErrors}
                      </span>
                    )}
                  </Link>
                )}

                {isOwner && (
                  <Link
                    href="/chat/tokens"
                    onClick={() => {
                      onClose();
                      onCloseDrawer();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                  >
                    <ChartColumn className="h-4 w-4 text-nc-muted" />
                    <span>Token</span>
                  </Link>
                )}

                {/* Cùng chỗ Gemini đặt ("Settings & help → Your public links"):
                    link chia sẻ là vật thể riêng, sống độc lập với đoạn chat
                    sinh ra nó, nên chỗ quản nó không nằm trong menu đoạn chat. */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenPublicLinks();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl hover:bg-nc-popup-hover transition cursor-pointer text-left text-nc-popup"
                >
                  <Link2 className="h-4 w-4 text-nc-muted" />
                  <span>Link công khai của bạn</span>
                </button>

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
                  onClick={onLogout}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl text-red-500 hover:bg-red-500/10 transition cursor-pointer text-left"
                >
                  <LogOut className="h-4 w-4 text-red-500" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            )}
          </div>
        </>
  );
}
