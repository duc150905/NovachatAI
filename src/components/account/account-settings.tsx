"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Gauge, KeyRound, Link2, Loader2, Sparkles, Trash2, UserX } from "lucide-react";
import { changePassword } from "@/app/(auth)/actions";
import { deleteAccount, deleteAllChatSessions } from "@/app/chat/actions";
import { saveCustomInstructions } from "@/app/chat/settings-actions";
import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@/lib/system-prompt";
import type { NovaUsageView } from "@/app/chat/nova-usage-actions";
import TwoFactorSection from "@/components/account/two-factor-section";
import Captcha, { type CaptchaHandle } from "@/components/auth/captcha";
import NovaUsageBar from "@/components/nova-usage-bar";
import ConfirmDialog from "@/components/chat/confirm-dialog";
import PublicLinksDialog from "@/components/chat/public-links-dialog";
import { useToast } from "@/components/ui/toast";
import { ACCENT_FILL, AVATAR_STYLE } from "@/lib/brand";

interface AccountSettingsProps {
  email: string;
  /**
   * Tài khoản có mật khẩu hay không.
   *
   * Người đăng nhập bằng Google KHÔNG có mật khẩu để mà đổi. Hiện form cho họ
   * là mời họ vào một ngõ cụt: nhập gì cũng sẽ báo "mật khẩu hiện tại không
   * đúng", vì không có mật khẩu hiện tại nào cả.
   */
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  /** null = chưa đặt gì. Xem `normalizeCustomInstructions`. */
  initialCustomInstructions: string | null;
  novaUsage: NovaUsageView;
}

export default function AccountSettings({
  email,
  hasPassword,
  twoFactorEnabled,
  initialCustomInstructions,
  novaUsage,
}: AccountSettingsProps) {
  const { showToast } = useToast();
  // HAI transition riêng, không dùng chung một cái.
  //
  // Dùng chung thì bấm "Xoá toàn bộ" cũng làm nút "Đổi mật khẩu" quay vòng —
  // isPending không nói cho biết việc NÀO đang chạy, nên mọi thứ đọc nó đều
  // tưởng là mình. Người dùng thấy một nút họ không hề bấm bỗng nhiên xoay.
  const [isChangingPassword, startPasswordTransition] = useTransition();
  const [isDeleting, startDeleteTransition] = useTransition();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [code, setCode] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);

  // Bản đã LƯU, giữ riêng khỏi nội dung đang gõ. Không có nó thì không biết
  // được người dùng có thay đổi gì chưa, và nút Lưu sẽ luôn sáng — mời bấm một
  // lượt ghi database không để làm gì.
  const [savedInstructions, setSavedInstructions] = useState(initialCustomInstructions ?? "");
  const [instructions, setInstructions] = useState(initialCustomInstructions ?? "");
  const [isSavingInstructions, startInstructionsTransition] = useTransition();

  const [showPublicLinks, setShowPublicLinks] = useState(false);
  const [showDeleteAllConfirm, setShowDeleteAllConfirm] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [isDeletingAccount, startDeleteAccountTransition] = useTransition();

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    const captcha = captchaRef.current?.check();
    if (captcha?.problem) {
      setPasswordError(captcha.problem);
      return;
    }
    setPasswordError(null);
    startPasswordTransition(async () => {
      const result = await changePassword(
        currentPassword,
        newPassword,
        twoFactorEnabled ? code : undefined,
        captcha?.token
      );
      captchaRef.current?.reset();
      if (result.error) {
        setPasswordError(result.error);
        setCode("");
        return;
      }
      setCode("");
      setCurrentPassword("");
      setNewPassword("");
      showToast(result.message ?? "Đã đổi mật khẩu.");
    });
  };

  const handleSaveInstructions = () => {
    startInstructionsTransition(async () => {
      // Dùng giá trị server TRẢ VỀ, không phải giá trị vừa gửi đi: server có
      // cắt khoảng trắng và áp trần độ dài, nên hai thứ đó có thể khác nhau.
      // Lấy bản của mình sẽ khiến nút Lưu mờ đi trong khi ô nhập vẫn đang hiện
      // một nội dung không trùng với thứ đã lưu.
      const { customInstructions } = await saveCustomInstructions(instructions);
      const saved = customInstructions ?? "";
      setSavedInstructions(saved);
      setInstructions(saved);
      showToast(saved ? "Đã lưu lời dặn riêng." : "Đã xoá lời dặn riêng.");
    });
  };

  const handleDeleteAll = () => {
    setShowDeleteAllConfirm(false);
    startDeleteTransition(async () => {
      const { count } = await deleteAllChatSessions();
      showToast(
        count === 0 ? "Không có cuộc trò chuyện nào để xoá." : `Đã xoá ${count} cuộc trò chuyện.`
      );
    });
  };

  const handleDeleteAccount = () => {
    setShowDeleteAccountConfirm(false);
    // Không có toast báo thành công: action tự chuyển hướng ra trang chủ, nên
    // component này bị gỡ trước khi kịp hiện gì.
    startDeleteAccountTransition(async () => {
      await deleteAccount();
    });
  };

  const inputClass =
    "w-full rounded-xl border px-3.5 py-2.5 text-[14px] outline-none transition";
  const inputStyle = {
    backgroundColor: "var(--nc-input-bg)",
    borderColor: "var(--nc-input-border)",
    color: "var(--nc-input-text)",
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-4 py-8 max-sm:pt-16 space-y-8">
        <div className="flex items-center gap-3">
          <Link
            href="/chat"
            className="rounded-lg p-1.5 transition-colors hover:bg-nc-popup-hover"
            aria-label="Quay lại trò chuyện"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-[22px] font-bold tracking-tight">Tài khoản</h1>
        </div>

        {/* ── Ai đang đăng nhập ── */}
        <section className="flex items-center gap-3 rounded-2xl border p-4" style={{ borderColor: "var(--nc-popup-border)" }}>
          <div
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-[16px] font-medium"
            style={AVATAR_STYLE}
          >
            {email.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-medium">{email}</p>
            <p className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
              {hasPassword ? "Đăng nhập bằng email và mật khẩu" : "Đăng nhập bằng Google"}
            </p>
          </div>
        </section>

        {/* ── Mức sử dụng ── */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <Gauge className="h-4 w-4" /> Mức sử dụng
          </h2>
          <NovaUsageBar usage={novaUsage} />
          <p className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
            Nova và Nova Code dùng chung mức này. Các mức Gemini tính riêng, theo lượt.
          </p>
        </section>

        {/* ── Mật khẩu ── */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <KeyRound className="h-4 w-4" /> Mật khẩu
          </h2>

          {hasPassword ? (
            <form onSubmit={handleChangePassword} className="space-y-3">
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Mật khẩu hiện tại"
                className={inputClass}
                style={inputStyle}
              />
              <input
                type="password"
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mật khẩu mới"
                className={inputClass}
                style={inputStyle}
              />

              {twoFactorEnabled && (
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={7}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Mã 6 số trong ứng dụng xác thực"
                  aria-label="Mã 6 số để đổi mật khẩu"
                  className={inputClass}
                  style={inputStyle}
                />
              )}

              {/* Supabase đòi CAPTCHA ở đây vì app kiểm mật khẩu cũ bằng cách đăng nhập lại.
                  Chỉ tải khi thật sự đổi mật khẩu, không phải mỗi lần mở trang. */}
              {currentPassword && <Captcha ref={captchaRef} />}

              {passwordError && (
                <p className="text-[13px] text-red-400">{passwordError}</p>
              )}

              <button
                type="submit"
                disabled={isChangingPassword}
                className="flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={ACCENT_FILL}
              >
                {isChangingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
                Đổi mật khẩu
              </button>
            </form>
          ) : (
            <p className="text-[14px] leading-relaxed" style={{ color: "var(--nc-sb-muted)" }}>
              Tài khoản này đăng nhập qua Google nên không có mật khẩu riêng. Đổi mật khẩu
              trong phần cài đặt tài khoản Google.
            </p>
          )}
        </section>

        <TwoFactorSection initialEnabled={twoFactorEnabled} />

        {/* ── Lời dặn riêng ── */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <Sparkles className="h-4 w-4" /> Lời dặn riêng
          </h2>
          <p className="text-[14px] leading-relaxed" style={{ color: "var(--nc-sb-muted)" }}>
            Những điều bạn muốn NovaChat luôn nhớ: cách xưng hô, ngôn ngữ trả lời, độ dài
            mong muốn, lĩnh vực bạn đang làm. Áp dụng cho mọi cuộc trò chuyện, kể cả những
            cuộc đã có sẵn.
          </p>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={MAX_CUSTOM_INSTRUCTIONS_LENGTH}
            rows={5}
            placeholder="Ví dụ: Hãy trả lời ngắn gọn, đi thẳng vào vấn đề. Tôi là sinh viên năm 3 ngành CNTT."
            aria-label="Lời dặn riêng cho trợ lý"
            className={`${inputClass} resize-y leading-relaxed`}
            style={inputStyle}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] tabular-nums" style={{ color: "var(--nc-sb-muted)" }}>
              {instructions.length}/{MAX_CUSTOM_INSTRUCTIONS_LENGTH}
            </span>
            <button
              type="button"
              onClick={handleSaveInstructions}
              disabled={isSavingInstructions || instructions === savedInstructions}
              className="flex items-center gap-2 rounded-full border px-5 py-2.5 text-[14px] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-nc-popup-hover"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              {isSavingInstructions && <Loader2 className="h-4 w-4 animate-spin" />}
              Lưu lời dặn
            </button>
          </div>
        </section>

        {/* ── Link công khai ── */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <Link2 className="h-4 w-4" /> Link công khai
          </h2>
          <p className="text-[14px] leading-relaxed" style={{ color: "var(--nc-sb-muted)" }}>
            Những cuộc trò chuyện bạn đã tạo link chia sẻ. Xoá link là người đang giữ nó
            cũng không mở được nữa.
          </p>
          <button
            type="button"
            onClick={() => setShowPublicLinks(true)}
            className="rounded-full border px-5 py-2.5 text-[14px] transition cursor-pointer hover:bg-nc-popup-hover"
            style={{ borderColor: "var(--nc-popup-border)" }}
          >
            Xem link đã chia sẻ
          </button>
        </section>

        {/* ── Vùng nguy hiểm ── */}
        <section className="space-y-3 rounded-2xl border p-4" style={{ borderColor: "rgba(239,68,68,.35)" }}>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-red-400">
            <Trash2 className="h-4 w-4" /> Xoá toàn bộ cuộc trò chuyện
          </h2>
          <p className="text-[14px] leading-relaxed" style={{ color: "var(--nc-sb-muted)" }}>
            Xoá mọi cuộc trò chuyện, tin nhắn, tệp đính kèm và link chia sẻ của bạn. Tài
            khoản vẫn còn, chỉ dữ liệu bị xoá. Không khôi phục lại được.
          </p>
          <button
            type="button"
            onClick={() => setShowDeleteAllConfirm(true)}
            disabled={isDeleting}
            className="flex items-center gap-2 rounded-full border px-5 py-2.5 text-[14px] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ borderColor: "rgba(239,68,68,.5)", color: "#ef4444" }}
          >
            {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
            Xoá toàn bộ
          </button>

          {/* Tách khỏi "xoá toàn bộ" bằng một đường kẻ, trong cùng vùng nguy
              hiểm: hai việc khác nhau về mức độ và người dùng phải thấy rõ
              điều đó — một cái giữ lại tài khoản, một cái thì không. */}
          <div className="pt-3 mt-1 border-t" style={{ borderColor: "rgba(239,68,68,.25)" }}>
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-red-400">
              <UserX className="h-4 w-4" /> Xoá tài khoản
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed" style={{ color: "var(--nc-sb-muted)" }}>
              Xoá vĩnh viễn tài khoản này cùng toàn bộ dữ liệu. Bạn sẽ bị đăng xuất ngay
              và không đăng nhập lại được bằng tài khoản này.
            </p>
            <button
              type="button"
              onClick={() => setShowDeleteAccountConfirm(true)}
              disabled={isDeletingAccount}
              className="mt-3 flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ backgroundColor: "#ef4444" }}
            >
              {isDeletingAccount && <Loader2 className="h-4 w-4 animate-spin" />}
              Xoá tài khoản
            </button>
          </div>
        </section>
      </div>

      {showPublicLinks && <PublicLinksDialog onClose={() => setShowPublicLinks(false)} />}

      {showDeleteAccountConfirm && (
        <ConfirmDialog
          title="Xoá tài khoản"
          message="Tài khoản và toàn bộ dữ liệu sẽ bị xoá vĩnh viễn. Bạn sẽ bị đăng xuất ngay lập tức và không đăng nhập lại được bằng tài khoản này."
          confirmLabel="Xoá tài khoản"
          requirePhrase={email}
          onConfirm={handleDeleteAccount}
          onClose={() => setShowDeleteAccountConfirm(false)}
        />
      )}

      {showDeleteAllConfirm && (
        <ConfirmDialog
          title="Xoá toàn bộ cuộc trò chuyện"
          message="Mọi cuộc trò chuyện, tin nhắn, tệp đính kèm và link chia sẻ của bạn sẽ bị xoá. Không khôi phục lại được."
          confirmLabel="Xoá toàn bộ"
          // Bắt gõ EMAIL của chính mình, cùng cách GitHub bắt gõ tên repo
          // trước khi xoá. Đây là nút duy nhất trong app xoá sạch mọi thứ một
          // lượt, mà hộp thoại chỉ-bấm-Xoá không chặn được kiểu tai nạn hay xảy
          // ra nhất: bấm nhanh trong lúc thử tính năng, tưởng đang ở tài khoản
          // test.
          //
          // Dùng email chứ không phải một cụm tiếng Việt như "XOÁ TOÀN BỘ": cụm
          // có dấu thì trên điện thoại đang để bàn phím tiếng Anh gõ rất phiền,
          // và một lớp chặn phiền tới mức không dùng được thì thành lỗi. Email
          // thì không dấu, và nó còn nói thẳng tài khoản NÀO sắp mất dữ liệu —
          // đúng câu hỏi mà người bấm nhầm đáng ra phải tự hỏi.
          requirePhrase={email}
          onConfirm={handleDeleteAll}
          onClose={() => setShowDeleteAllConfirm(false)}
        />
      )}
    </div>
  );
}
