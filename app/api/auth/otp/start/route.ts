import { NextRequest, NextResponse } from "next/server";
import { checkPhone, phoneErrorMessage } from "@/lib/auth/phone";
import { getRequestIp, reserveOtpSend } from "@/lib/auth/rateLimit";
import { rateLimitResponse, sendFailureResponse } from "@/lib/auth/responses";
import { startVerification } from "@/lib/auth/twilio";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const checked = checkPhone(body?.phone ?? "");
  if (!checked.ok) {
    return NextResponse.json({ error: phoneErrorMessage(checked.reason) }, { status: 400 });
  }
  const phone = checked.e164;

  const blocked = await reserveOtpSend(phone, getRequestIp(request));
  if (blocked) return rateLimitResponse(blocked);

  const result = await startVerification(phone);
  if (!result.ok) return sendFailureResponse(result);

  return NextResponse.json({ ok: true, phone });
}
