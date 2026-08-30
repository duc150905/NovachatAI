"use client";

import { useState, useTransition, useCallback, useEffect, useRef } from "react";
import NovaLogo from "@/components/nova-logo";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  createChatSession,
  deleteChatSession,
  getChatSessions,
  renameChatSession,
  searchChats,
  togglePinChatSession,
  type ChatSearchResult,
} from "@/app/chat/actions";
import { logout } from "@/app/(auth)/actions";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";
import SidebarChatItem, { type ChatSession } from "./sidebar-chat-item";
import PublicLinksDialog from "./public-links-dialog";
import { reportError } from "@/lib/report-error";
import ConfirmDialog from "./confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { ACCENT, ACCENT_GRADIENT } from "@/lib/brand";
import { applyTheme, DEFAULT_THEME, readStoredTheme, type Theme } from "@/lib/theme";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import KeyHint from "@/components/ui/key-hint";
import {
  LogOut,
  Loader2,
  Settings,
  Search,
  Sun,
  Moon,
  Plus,
  PanelLeft,
  Link2,
  AlertTriangle,
  MessageSquareHeart,
  // Đổi tên khi import: kiểu `User` của Supabase đã chiếm tên này ở trên.
  User as UserIcon,
} from "lucide-react";

interface ChatSidebarProps {
  initialSessions: ChatSession[];
  /** Còn đoạn chat cũ hơn trang đầu hay không. */
  initialHasMore: boolean;
  /**
   * Chủ app thấy thêm lối vào trang Phản hồi.
   *
   * Chỉ là chuyện HIỂN THỊ. Trang đó tự kiểm quyền lần nữa và trả 404 cho người
   * khác, nên giấu mục menu không phải là lớp bảo vệ — chỉ là không bày ra một
   * lối đi mà người ta không mở được.
   */
  isOwner: boolean;
  /**
   * Số lần lỗi chủ app chưa xem, cho huy hiệu cạnh mục "Lỗi". Luôn 0 với người
   * khác, nên không cần rẽ nhánh theo `isOwner` ở chỗ hiện số.
   */
  unseenErrors: number;
  /** Mở ngăn kéo — cần cho Ctrl+K khi ô tìm kiếm đang bị ngăn kéo che. */
  onOpenDrawer: () => void;
  isDrawerOpen: boolean;
  onCloseDrawer: () => void;
}

const COLLAPSED_WIDTH = 68;
const SIDEBAR_WIDTH = 300;
// Dưới ngưỡng này thì tự thu sidebar về dạng icon: vùng chat bị giới hạn ở
// max-w-3xl (768px), cộng 300px sidebar là ~1068px — hẹp hơn nữa thì khung chat
// bắt đầu bị bóp lại. 1024 là mốc quy ước gần nhất.
const NARROW_QUERY = "(max-width: 1023px)";

export default function ChatSidebar({
  initialSessions,
  initialHasMore,
  isOwner,
  unseenErrors,
  isDrawerOpen,
  onCloseDrawer,
  onOpenDrawer,
}: ChatSidebarProps) {
  const { showToast } = useToast();
  const params = useParams();
  const router = useRouter();
  const activeChatId = params.chatId as string;

  const [sessions, setSessions] = useState<ChatSession[]>(initialSessions);

  /**
   * Còn đoạn chat cũ hơn những gì đang hiện hay không.
   *
   * Danh sách này phân trang bằng CON TRỎ neo vào hàng cuối, không phải offset:
   * tạo đoạn chat mới là việc xảy ra liên tục ngay trong lúc người dùng cuộn,
   * và offset sẽ khiến trang sau lặp lại đúng một dòng của trang trước.
   */
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  /**
   * Mốc đặt ở cuối danh sách. Nó lọt vào tầm nhìn nghĩa là người dùng đã cuộn
   * tới đáy — lúc đó tải trang tiếp theo.
   */
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleLoadMore = useCallback(async () => {
    const last = sessions[sessions.length - 1];
    if (!last || isLoadingMore) return;

    setIsLoadingMore(true);
    try {
      const page = await getChatSessions({
        before: { pinned: last.pinned, createdAt: last.createdAt },
      });
      // Lọc trùng theo id trước khi nối: một đoạn chat vừa được ghim trong lúc
      // đang cuộn có thể nhảy lên nhóm trên và lọt vào cả hai trang.
      setSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...page.sessions.filter((session) => !seen.has(session.id))];
      });
      setHasMore(page.hasMore);
    } catch (error) {
      reportError("thanh bên/tải thêm", error);
      showToast("Không tải thêm được cuộc trò chuyện.");
    } finally {
      setIsLoadingMore(false);
    }
  }, [sessions, isLoadingMore, showToast]);

  /**
   * Cuộn tới đáy thì tự tải tiếp — không có nút "xem thêm".
   *
   * `root` là chính khung cuộn của danh sách, không phải cửa sổ trình duyệt:
   * danh sách cuộn BÊN TRONG thanh bên, nên với `root` mặc định thì mốc này
   * được coi là đã hiện ngay từ đầu và trang sau tải ngay lập tức.
   *
   * `rootMargin` dương để bắt đầu tải TRƯỚC khi người dùng chạm đáy thật —
   * nếu đợi tới đúng đáy thì họ luôn nhìn thấy một khoảng trống rồi mới thấy
   * nội dung.
   *
   * Không cần chặn gọi trùng ở đây: `handleLoadMore` đã tự bỏ qua khi đang
   * tải. Và khi danh sách ngắn hơn khung nhìn, mốc hiện ngay — vòng lặp tự
   * dừng vì `hasMore` thành false, đúng hành vi mong muốn: lấp đầy màn hình.
   */
  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void handleLoadMore();
      },
      { root: scrollRef.current, rootMargin: "200px" }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, handleLoadMore]);
  const [isPending, startTransition] = useTransition();
  const [creatingId, setCreatingId] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  // Tooltip của nút đóng/mở thanh bên. Dùng lại đúng khuôn của sidebar-chat-item:
  // position fixed + toạ độ đo lúc hover, và tự tắt khi cuộn. Native `title` không
  // dùng được ở đây vì nó hiện chậm và không tạo được viên thuốc bo tròn.
  const [togglePos, setTogglePos] = useState<{ top: number; left: number } | null>(null);
  // Lúc THU GỌN, chỗ này hiện logo; rê chuột vào mới đổi thành icon đóng/mở.
  const [isHoveringToggle, setIsHoveringToggle] = useState(false);

  // Tắt tooltip khi cuộn, y như sidebar-chat-item: toạ độ chỉ đo một lần lúc
  // hover, còn tooltip thì position fixed nên nó sẽ đứng yên trong khi thứ bên
  // dưới trôi đi. Nghe listener ở pha capture vì sự kiện scroll không nổi bọt.
  useEffect(() => {
    if (!togglePos) return;
    const handleScroll = () => setTogglePos(null);
    window.addEventListener("scroll", handleScroll, { capture: true });
    return () => window.removeEventListener("scroll", handleScroll, { capture: true });
  }, [togglePos]);
  const [isNarrow, setIsNarrow] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  /**
   * Kết quả tìm kiếm, GẮN LIỀN với truy vấn đã sinh ra nó.
   *
   * Giữ kèm `query` thay vì chỉ mảng kết quả: nhờ vậy phần render biết được
   * kết quả đang có là của lượt gõ hiện tại hay của lượt trước. Không có nó thì
   * gõ thêm một chữ sẽ thấy kết quả cũ đứng đó như thể là kết quả mới.
   */
  const [searchState, setSearchState] = useState<{
    query: string;
    results: ChatSearchResult[];
  } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showThemeSubmenu, setShowThemeSubmenu] = useState<boolean>(false);
  const [showPublicLinks, setShowPublicLinks] = useState<boolean>(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState<boolean>(false);
  // id đoạn chat đang chờ xác nhận xoá; null nghĩa là không hỏi ai cả.
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  // Chỉ để hiện chữ "Sáng"/"Tối" trong menu. Class thật trên <html> do script
  // nội tuyến ở layout.tsx gắn từ trước khi trang được vẽ (xem @/lib/theme) —
  // state này chạy sau và không quyết định màu của khung hình đầu tiên.
  const [currentTheme, setCurrentTheme] = useState<Theme>(DEFAULT_THEME);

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

    const saved = readStoredTheme();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- khôi phục theme đã lưu khi mount
    setCurrentTheme(saved);
    // Gọi lại applyTheme dù script ở layout đã gắn class: rẻ, và nếu script bị
    // chặn (CSP, tiện ích mở rộng) thì đây là lưới đỡ — chậm hơn một nhịp còn
    // hơn là nhãn nói "Tối" trong khi màn hình đang sáng.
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
        reportError("thanh bên/tạo đoạn chat", err);
      } finally {
        setCreatingId(false);
      }
    });
  }, [creatingId, isPending, router, onCloseDrawer]);

  // Chỉ ghi lại đoạn chat nào đang chờ xác nhận; việc xoá thật nằm ở
  // confirmDeleteChat bên dưới.
  const handleDeleteChat = useCallback((chatId: string) => {
    setPendingDeleteId(chatId);
  }, []);

  const confirmDeleteChat = useCallback(
    (chatId: string) => {
      setPendingDeleteId(null);
      setDeletingId(chatId);
      startTransition(async () => {
        try {
          await deleteChatSession(chatId);
          setSessions((prev) => prev.filter((s) => s.id !== chatId));
          if (activeChatId === chatId) router.push("/chat");
        } catch (err) {
          reportError("thanh bên/xoá đoạn chat", err);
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
          reportError("thanh bên/đổi tên", err);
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
        reportError("thanh bên/ghim", err);
      }
    });
  }, []);

  const handleThemeChange = useCallback((theme: Theme) => {
    setCurrentTheme(theme);
    applyTheme(theme);
    setShowThemeSubmenu(false);
    setShowSettings(false);
  }, []);

  // Đóng luôn menu cài đặt trước khi mở hộp thoại: hộp thoại phủ kín màn hình,
  // để menu mở phía sau thì bấm "Hủy" xong người dùng quay lại một menu tưởng
  // như chưa từng đóng.
  const handleLogout = useCallback(() => {
    setShowSettings(false);
    setShowLogoutConfirm(true);
  }, []);

  /**
   * Tìm kiếm chạy Ở SERVER, tra cả tiêu đề lẫn nội dung tin nhắn.
   *
   * Trước đây chỗ này lọc `sessions` ngay tại client theo tiêu đề — nghĩa là
   * tìm một câu đã từng hỏi thì không bao giờ ra, vì nội dung tin nhắn chưa hề
   * có mặt ở client.
   *
   * Hoãn 250ms rồi mới gọi: gõ "thuật toán" là 9 lần nhấn phím, tức 9 vòng gọi
   * server nếu gọi ngay mỗi ký tự. `cancelled` chặn kết quả của lượt gõ cũ ghi
   * đè lên lượt mới khi hai request về không đúng thứ tự.
   */
  useEffect(() => {
    const query = searchQuery.trim();
    // Không gọi setState ở đây: phần render đã tự bỏ qua kết quả cũ khi `query`
    // không khớp, nên không cần dọn state — mà gọi setState thẳng trong thân
    // effect cũng là thứ React nói rõ là không nên.
    if (!query) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = await searchChats(query);
        if (!cancelled) setSearchState({ query, results });
      } catch (err) {
        reportError("thanh bên/tìm kiếm", err);
        if (!cancelled) setSearchState({ query, results: [] });
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  /**
   * Ctrl/Cmd+K đưa con trỏ vào ô tìm kiếm.
   *
   * Trên điện thoại ô đó nằm trong ngăn kéo đang đóng, nên phải mở ngăn kéo
   * trước rồi mới focus — và focus phải hoãn một nhịp, vì lúc gọi thì ô nhập
   * chưa có mặt trong DOM. Bàn phím ngoài cắm vào máy tính bảng là có thật, nên
   * nhánh này không phải chuyện lý thuyết.
   */
  const focusSearch = useCallback(() => {
    if (isCollapsed && !isDrawerOpen) onOpenDrawer();
    requestAnimationFrame(() => {
      document.getElementById("sidebar-search")?.focus();
    });
  }, [isCollapsed, isDrawerOpen, onOpenDrawer]);

  useKeyboardShortcuts({ onSearch: focusSearch, onNewChat: handleNewChat });

  const isSearchMode = searchQuery.trim().length > 0;
  // null = chưa có kết quả cho ĐÚNG truy vấn đang gõ, tức là đang tìm.
  const searchResults =
    searchState?.query === searchQuery.trim() ? searchState.results : null;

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
        {/* onClick đóng ngăn kéo: trên điện thoại, bấm logo là điều hướng về
            /chat, mà để ngăn kéo che màn hình thì người dùng phải bấm thêm một
            lần nữa mới thấy thứ mình vừa mở. */}
        {!isCompact && (
          <Link href="/chat" onClick={onCloseDrawer} className="flex items-center gap-2 flex-1 min-w-0 pl-1">
            <NovaLogo size={32} className="rounded-[25%] flex-shrink-0" />
            {/* Chữ ngắn nên gradient trắng -> xám của landing page chỉ đọc được
                như "chữ mờ dần", không như hiệu ứng chuyển sắc — bỏ gradient,
                dùng màu đặc để rõ và sáng nhất trên nền tối. */}
            <span className="font-bold text-[15px] truncate" style={{ color: "var(--nc-sb-text)" }}>
              NovaChat AI
            </span>
          </Link>
        )}

        {/* Lúc thu gọn, ô này hiện LOGO chứ không để trống — rê chuột vào thì logo
            đổi thành icon đóng/mở. Trước đây thu gọn xong là logo biến mất hẳn,
            thanh bên chỉ còn một nút trơ trọi không nói lên đang ở app nào.

            Ô luôn rộng đúng 32px ở cả hai trạng thái, nên lúc logo đổi sang icon
            không có gì nhảy vị trí. */}
        <button
          // Cùng một nút, hai nghĩa tuỳ tầng: trên máy tính là "thu gọn/mở rộng
          // cột", trên điện thoại (ngăn kéo đang mở) là "đóng ngăn kéo". Cùng
          // một ý niệm "cất thanh bên đi" nên không cần icon thứ hai.
          //
          // Không cần kiểm tra chiều rộng màn hình: ngăn kéo chỉ mở được ở tầng
          // ≤639px, nên isDrawerOpen === true đã hàm ý đang ở điện thoại.
          onClick={isDrawerOpen ? onCloseDrawer : toggleCollapse}
          // 32px ở máy tính, nới lên 44px từ tầng điện thoại: đó là cỡ tối thiểu
          // bấm được bằng ngón tay, còn 32px thì chỉ vừa cho con trỏ chuột.
          className="h-8 w-8 max-sm:h-11 max-sm:w-11 flex items-center justify-center rounded-lg transition-colors cursor-pointer flex-shrink-0"
          // Cùng --nc-msg-text với icon `+` và kính lúp ngay bên dưới; trước đây
          // còn sót lại --nc-sb-muted nên nhìn mờ hơn hẳn các icon khác.
          style={{ color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => {
            setIsHoveringToggle(true);
            const rect = e.currentTarget.getBoundingClientRect();
            setTogglePos({ top: rect.top + rect.height / 2, left: rect.right + 8 });
            // Nền hover chỉ hợp khi đang hiện ICON. Lúc hiện logo thì logo đã có
            // nền gradient riêng, phủ thêm nền xám ra sau là thừa — nhưng vì hover
            // luôn kéo theo việc đổi sang icon nên hai thứ này luôn đi cùng nhau.
            e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)";
          }}
          onMouseLeave={(e) => {
            setIsHoveringToggle(false);
            setTogglePos(null);
            e.currentTarget.style.backgroundColor = "transparent";
          }}
          // isCompact chứ không phải isCollapsed: lúc ngăn kéo đang mở thì
          // isCollapsed vẫn true (màn hình < 1024px) nhưng việc bấm nút là ĐÓNG,
          // không phải mở.
          aria-label={isCompact ? "Mở thanh bên" : "Đóng thanh bên"}
        >
          {isCompact && !isHoveringToggle ? (
            <NovaLogo size={32} className="rounded-[25%]" />
          ) : (
            <PanelLeft className="h-[18px] w-[18px]" />
          )}
        </button>
      </div>

      {/* Tooltip của nút đóng/mở. position fixed + toạ độ đo lúc hover, giống
          sidebar-chat-item — thanh bên chỉ rộng 68px lúc thu gọn nên tooltip đặt
          absolute sẽ bị kẹt trong đó, không tràn ra vùng chat được. */}
      {togglePos && (
        <div
          className="fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[13px] pointer-events-none shadow-xl"
          aria-hidden="true"
          style={{
            top: togglePos.top,
            left: togglePos.left,
            backgroundColor: "var(--nc-popup-bg)",
            borderColor: "var(--nc-popup-border)",
            color: "var(--nc-popup-text)",
          }}
        >
          {isCompact ? "Mở thanh bên" : "Đóng thanh bên"}
        </div>
      )}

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
            <span className="flex-1 text-left">Cuộc trò chuyện mới</span>
            {/* Hiện phím tắt ngay tại nút: đây là chỗ duy nhất người dùng nhìn
                khi họ đang muốn làm đúng việc này. */}
            <KeyHint keys={["mod", "shift", "O"]} />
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
            {/* Ẩn khi đang gõ: lúc đó người dùng đã ở trong ô rồi, nhắc cách mở
                ô là thừa — và chỗ đó cần cho chính chữ họ đang gõ. */}
            {!searchQuery && <KeyHint keys={["mod", "K"]} />}
          </div>
        </div>
      )}

      {/* ── DANH SÁCH CHAT ── */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-2 pb-2">
        {!isCompact && (
          <p className="text-[12px] px-2 pt-3 pb-1.5" style={{ color: "var(--nc-sb-muted)" }}>
            {isSearchMode ? "Kết quả tìm kiếm" : "Gần đây"}
          </p>
        )}

        {/* Lúc thu gọn thì KHÔNG liệt kê đoạn chat nữa.
            Trước đây chỗ này hiện tối đa 8 icon, nhưng mọi icon đều giống hệt
            nhau nên nhìn vào không phân biệt được chat nào với chat nào — phải
            rê chuột từng cái đọc tooltip mới biết. Đổi lại nó chiếm gần hết
            chiều cao sidebar. Muốn chọn đoạn chat thì mở sidebar ra. */}
        {isCompact ? null : isSearchMode ? (
          /* Kết quả tìm kiếm dựng riêng, KHÔNG dùng SidebarChatItem: thẻ đó có
             menu đổi tên / ghim / xoá, mà ở chế độ tìm kiếm thứ người ta cần là
             ĐỌC đoạn trích rồi bấm vào — quản lý đoạn chat thì quay lại danh
             sách thường. */
          searchResults === null ? (
            <p className="text-[13px] text-center py-6 px-3" style={{ color: "var(--nc-sb-muted)" }}>
              Đang tìm…
            </p>
          ) : searchResults.length === 0 ? (
            <p className="text-[13px] text-center py-6 px-3" style={{ color: "var(--nc-sb-muted)" }}>
              Không tìm thấy kết quả
            </p>
          ) : (
            <div className="space-y-0.5">
              {searchResults.map((result) => (
                <Link
                  key={result.chatId}
                  href={`/chat/${result.chatId}`}
                  onClick={onCloseDrawer}
                  className="block rounded-lg px-2 py-2 transition-colors"
                  style={{
                    backgroundColor:
                      activeChatId === result.chatId ? "var(--nc-sb-active)" : "transparent",
                  }}
                  onMouseEnter={(e) => {
                    if (activeChatId !== result.chatId)
                      e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)";
                  }}
                  onMouseLeave={(e) => {
                    if (activeChatId !== result.chatId)
                      e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <p className="truncate text-[14px]" style={{ color: "var(--nc-sb-text)" }}>
                    {result.title}
                  </p>
                  {/* Không có đoạn trích nghĩa là khớp ở TIÊU ĐỀ — chính dòng
                      trên đã là chỗ khớp rồi, thêm gì nữa cũng thừa. */}
                  {result.snippet && (
                    <p
                      className="mt-0.5 line-clamp-2 text-[12px] leading-snug"
                      style={{ color: "var(--nc-sb-muted)" }}
                    >
                      {result.snippet}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          )
        ) : sessions.length === 0 ? (
          <p className="text-[13px] text-center py-6 px-3" style={{ color: "var(--nc-sb-muted)" }}>
            Chưa có cuộc trò chuyện nào
          </p>
        ) : (
          <div className="space-y-0.5">
            {sessions.map((session) => (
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

            {hasMore && (
              // Mốc quan sát: cuộn tới đây là tải trang tiếp theo. Nó phải nằm
              // TRONG danh sách chứ không phải ngoài khung cuộn, vì
              // IntersectionObserver bên dưới lấy chính khung cuộn làm `root`.
              <div
                ref={loadMoreRef}
                role="status"
                className="flex items-center justify-center py-3"
                style={{ color: "var(--nc-sb-muted)" }}
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                {/* Chữ chỉ dành cho trình đọc màn hình. Vòng xoay nói đủ cho
                    người nhìn thấy nó, nhưng với người dùng trình đọc thì một
                    icon quay là im lặng hoàn toàn. */}
                <span className="sr-only">Đang tải thêm cuộc trò chuyện</span>
              </div>
            )}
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
                  {/* Trang tài khoản, KHÔNG phải hộp thoại: nó chứa form đổi mật
                      khẩu và một vùng xoá dữ liệu — quá nhiều thứ cho một popup
                      rộng 256px neo ở góc màn hình. Đóng ngăn kéo luôn, vì trên
                      điện thoại điều hướng xong mà ngăn kéo còn che thì phải bấm
                      thêm một lần nữa mới thấy trang vừa mở. */}
                  <Link
                    href="/chat/account"
                    onClick={() => {
                      setShowSettings(false);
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
                        setShowSettings(false);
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
                        setShowSettings(false);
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

                  {/* Cùng chỗ Gemini đặt ("Settings & help → Your public links"):
                      link chia sẻ là vật thể riêng, sống độc lập với đoạn chat
                      sinh ra nó, nên chỗ quản nó không nằm trong menu đoạn chat. */}
                  <button
                    onClick={() => {
                      setShowSettings(false);
                      setShowPublicLinks(true);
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
              className="relative h-8 w-8 rounded-full flex items-center justify-center text-white font-medium text-[14px] cursor-pointer transition-all"
              style={{ backgroundImage: ACCENT_GRADIENT }}
              title={fullName}
            >
              {initialLetter}
              {/* Chấm đỏ ngay trên nút, không chỉ trong menu: huy hiệu nằm
                  trong popover thì chỉ thấy được sau khi đã mở popover — tức là
                  chỉ thấy khi đã đi tìm, đúng lúc nó hết tác dụng. */}
              {unseenErrors > 0 && (
                <span
                  className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-500"
                  aria-hidden="true"
                />
              )}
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
              {unseenErrors > 0 && (
                <span className="h-2 w-2 flex-shrink-0 rounded-full bg-red-500" aria-hidden="true" />
              )}
              <Settings className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-sb-muted)" }} />
            </button>
          </div>
        )}
      </div>

      {showPublicLinks && <PublicLinksDialog onClose={() => setShowPublicLinks(false)} />}

      {pendingDeleteId && (
        <ConfirmDialog
          title="Xoá cuộc trò chuyện"
          message={`"${
            sessions.find((s) => s.id === pendingDeleteId)?.title ?? "Cuộc trò chuyện"
          }" và toàn bộ tin nhắn bên trong sẽ bị xoá. Không khôi phục lại được.`}
          confirmLabel="Xoá"
          onConfirm={() => confirmDeleteChat(pendingDeleteId)}
          onClose={() => setPendingDeleteId(null)}
        />
      )}

      {showLogoutConfirm && (
        <ConfirmDialog
          title="Đăng xuất"
          message="Bạn sẽ cần đăng nhập lại để mở các đoạn chat của mình."
          confirmLabel="Đăng xuất"
          onConfirm={logout}
          onClose={() => setShowLogoutConfirm(false)}
        />
      )}
    </aside>
  );
}
