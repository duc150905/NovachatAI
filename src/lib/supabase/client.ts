import { createBrowserClient } from "@supabase/ssr";

// Hàm tạo Supabase client sử dụng ở phía Client (Browser Components)
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
