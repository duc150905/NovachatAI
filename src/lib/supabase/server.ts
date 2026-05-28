import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Hàm tạo Supabase client sử dụng ở phía Server (Server Components, Server Actions, API Routes)
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Có thể bỏ qua lỗi này nếu được gọi từ Server Component 
            // vì middleware đã chịu trách nhiệm làm mới session.
          }
        },
      },
    }
  );
}
