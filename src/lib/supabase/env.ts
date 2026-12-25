export function getSupabaseEnv() {
  // Phải viết đầy đủ process.env.NEXT_PUBLIC_* để Next.js inline được vào bundle client.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. " +
        "Copy .env.example thành .env.local rồi điền giá trị (trên Vercel: Project Settings > Environment Variables).",
    );
  }

  return { url, publishableKey };
}
