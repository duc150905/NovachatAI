import type { Metadata } from "next";
import { redirect } from "next/navigation";
import VerifyCodeForm from "@/components/auth/verify-code-form";
import { safeNextPath } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";
import { missingSecondFactor } from "@/lib/two-factor";

export const metadata: Metadata = { title: "Nhập mã xác thực" };

/**
 * Lớp thứ hai khi đăng nhập. `lib/supabase/session.ts` đưa người mới qua một lớp tới
 * đây, kèm `next` là nơi họ định tới.
 */
export default async function VerifyCodePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const destination = safeNextPath(typeof next === "string" ? next : null);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await missingSecondFactor(supabase, user))) redirect(destination);

  return <VerifyCodeForm next={destination} />;
}
