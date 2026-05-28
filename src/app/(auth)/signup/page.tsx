"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signup } from "../actions";
import { Sparkles, ArrowRight, Loader2, CheckCircle2 } from "lucide-react";

export default function SignupPage() {
  const [state, formAction, isPending] = useActionState(signup, null);

  return (
    <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100">
      {/* Background Glow effects */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md bg-white/5 border border-white/10 backdrop-blur-xl rounded-2xl p-8 shadow-2xl relative overflow-hidden">
        {/* Header */}
        <div className="flex flex-col items-center mb-8">
          <div className="h-12 w-12 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-xl flex items-center justify-center shadow-lg shadow-purple-500/20 mb-4">
            <Sparkles className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
            Đăng ký tài khoản
          </h1>
          <p className="text-sm text-slate-400 mt-2">
            Đăng ký để khám phá trợ lý thông minh NovaChat
          </p>
        </div>

        {/* Success State */}
        {state?.success ? (
          <div className="text-center py-6 space-y-4">
            <div className="flex justify-center">
              <CheckCircle2 className="h-16 w-16 text-emerald-500 animate-bounce" />
            </div>
            <p className="text-sm text-slate-300 font-medium">
              {state.success}
            </p>
            <div className="pt-4">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-semibold rounded-lg px-6 py-3 text-sm cursor-pointer shadow-lg active:scale-[0.98] transition-all"
              >
                Đăng nhập ngay
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          /* Form */
          <form action={formAction} className="space-y-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Email
              </label>
              <input
                type="email"
                name="email"
                required
                placeholder="ten@example.com"
                className="w-full bg-slate-900/50 border border-white/10 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition duration-200 placeholder-slate-500 text-white"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Mật khẩu
              </label>
              <input
                type="password"
                name="password"
                required
                placeholder="Tối thiểu 6 ký tự"
                minLength={6}
                className="w-full bg-slate-900/50 border border-white/10 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition duration-200 placeholder-slate-500 text-white"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Xác nhận Mật khẩu
              </label>
              <input
                type="password"
                name="confirmPassword"
                required
                placeholder="Nhập lại mật khẩu"
                className="w-full bg-slate-900/50 border border-white/10 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition duration-200 placeholder-slate-500 text-white"
              />
            </div>

            {state?.error && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-xs text-red-400 text-center">
                {state.error}
              </div>
            )}

            <button
              type="submit"
              disabled={isPending}
              className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-semibold rounded-lg py-3 text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-purple-600/20 hover:shadow-purple-600/30 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none"
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang đăng ký...
                </>
              ) : (
                <>
                  Đăng ký
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        )}

        {/* Footer */}
        {!state?.success && (
          <div className="mt-8 text-center text-xs text-slate-400">
            Đã có tài khoản?{" "}
            <Link
              href="/login"
              className="text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 transition"
            >
              Đăng nhập
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
