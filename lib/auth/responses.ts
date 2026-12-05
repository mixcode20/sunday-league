import "server-only";

import { NextResponse } from "next/server";
import type { CheckResult, VerifyResult } from "@/lib/auth/twilio";

export const sendFailureResponse = (result: Exclude<VerifyResult, { ok: true }>) => {
  const { message, status } =
    result.reason === "invalid_number"
      ? { message: "That number can't receive texts. Check it and try again.", status: 400 }
      : result.reason === "rate_limited"
        ? { message: "Too many codes requested. Wait 10 minutes and try again.", status: 429 }
        : result.reason === "not_configured" || result.reason === "account_restricted"
          ? { message: "Phone sign-in isn't available yet. Ask the organiser.", status: 503 }
          : { message: "Could not send a code. Try again.", status: 502 };
  return NextResponse.json({ error: message }, { status });
};

export const checkFailureResponse = (result: Exclude<CheckResult, { ok: true }>) => {
  const { message, status } =
    result.reason === "expired"
      ? { message: "That code has expired. Send a new one.", status: 410 }
      : result.reason === "rate_limited"
        ? { message: "Too many attempts. Send a new code.", status: 429 }
        : result.reason === "not_configured"
          ? { message: "Phone sign-in isn't set up yet.", status: 500 }
          : { message: "Could not check the code. Try again.", status: 502 };
  return NextResponse.json({ error: message }, { status });
};

export const rateLimitResponse = (blocked: "limited" | "error") =>
  blocked === "error"
    ? NextResponse.json({ error: "Could not send a code. Try again." }, { status: 500 })
    : NextResponse.json(
        { error: "Too many codes requested. Wait 10 minutes and try again." },
        { status: 429 }
      );
