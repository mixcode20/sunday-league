import { NextRequest, NextResponse } from "next/server";
import { getRequestIp, reserveOtpSend } from "@/lib/auth/rateLimit";
import { rateLimitResponse, sendFailureResponse } from "@/lib/auth/responses";
import { getSession } from "@/lib/auth/session";
import { startVerification } from "@/lib/auth/twilio";

// Deleting a profile needs a fresh code to the linked number, so someone who
// picks up an unlocked phone or a shared laptop can't wipe it. The browser
// never knows the number; the server texts the session's own.
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session?.player) {
    return NextResponse.json({ error: "You're not signed in." }, { status: 401 });
  }

  const blocked = await reserveOtpSend(session.phone, getRequestIp(request));
  if (blocked) return rateLimitResponse(blocked);

  const result = await startVerification(session.phone);
  if (!result.ok) return sendFailureResponse(result);

  return NextResponse.json({ ok: true });
}
