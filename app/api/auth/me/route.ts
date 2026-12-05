import { NextResponse } from "next/server";
import { toMeResponse } from "@/lib/auth/me";
import { getSession } from "@/lib/auth/session";

export async function GET() {
  const session = await getSession();
  return NextResponse.json(toMeResponse(session), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
