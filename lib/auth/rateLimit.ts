import "server-only";

import { supabaseServer } from "@/lib/supabase";

// Each code costs money, so cap sends before Twilio does. Every send is logged
// in auth_otp_requests, which this counts.
const PER_PHONE_LIMIT = 3;
const PER_PHONE_WINDOW_MS = 10 * 60 * 1000;
const PER_IP_LIMIT = 10;
const PER_IP_WINDOW_MS = 60 * 60 * 1000;

export const getRequestIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
  request.headers.get("x-real-ip") ||
  null;

// Returns null when allowed (and records the send), otherwise the reason.
export const reserveOtpSend = async (
  phone: string,
  ip: string | null
): Promise<null | "limited" | "error"> => {
  const supabase = supabaseServer();
  const now = Date.now();

  const [phoneCount, ipCount] = await Promise.all([
    supabase
      .from("auth_otp_requests")
      .select("id", { count: "exact", head: true })
      .eq("phone_e164", phone)
      .gte("created_at", new Date(now - PER_PHONE_WINDOW_MS).toISOString()),
    ip
      ? supabase
          .from("auth_otp_requests")
          .select("id", { count: "exact", head: true })
          .eq("ip", ip)
          .gte("created_at", new Date(now - PER_IP_WINDOW_MS).toISOString())
      : Promise.resolve({ count: 0, error: null }),
  ]);

  if (phoneCount.error || ipCount.error) {
    console.error("[auth] rate limit lookup failed", phoneCount.error ?? ipCount.error);
    return "error";
  }
  if ((phoneCount.count ?? 0) >= PER_PHONE_LIMIT || (ipCount.count ?? 0) >= PER_IP_LIMIT) {
    return "limited";
  }

  await supabase.from("auth_otp_requests").insert({ phone_e164: phone, ip });
  return null;
};
