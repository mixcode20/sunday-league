import "server-only";

// Twilio Verify over plain REST: two calls, so no SDK dependency.
// https://www.twilio.com/docs/verify/api
//
// Auth uses an API key (SK...) and its secret, which can be revoked without
// rotating the account's main auth token.

type VerifyConfig = {
  serviceSid: string;
  username: string;
  password: string;
};

const getConfig = (): VerifyConfig | null => {
  const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const apiKeySid = process.env.TWILIO_API_KEY_SID;
  const apiKeySecret = process.env.TWILIO_API_KEY_SECRET;
  if (!serviceSid || !apiKeySid || !apiKeySecret) return null;
  return { serviceSid, username: apiKeySid, password: apiKeySecret };
};

// Local development without Twilio credentials: no SMS is sent and the code
// is DEV_OTP_CODE. Never active in production builds, which includes Vercel
// previews, so a missing env var there fails closed instead.
const DEV_OTP_CODE = "000000";
const isDevBypass = () => process.env.NODE_ENV !== "production" && !getConfig();

export type VerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason: "not_configured" | "account_restricted" | "invalid_number" | "rate_limited" | "failed";
    };

export type CheckResult =
  | { ok: true; approved: boolean }
  | { ok: false; reason: "not_configured" | "expired" | "rate_limited" | "failed" };

const post = async (config: VerifyConfig, path: string, body: Record<string, string>) => {
  const credentials = Buffer.from(`${config.username}:${config.password}`).toString("base64");
  return fetch(`https://verify.twilio.com/v2/Services/${config.serviceSid}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
};

const readTwilioError = async (response: Response) => {
  try {
    const data = (await response.json()) as { code?: number; message?: string };
    return { code: data.code ?? null, message: data.message ?? null };
  } catch {
    return { code: null, message: null };
  }
};

export const startVerification = async (phoneE164: string): Promise<VerifyResult> => {
  if (isDevBypass()) {
    console.info(`[auth] dev OTP for ${phoneE164}: ${DEV_OTP_CODE}`);
    return { ok: true };
  }
  const config = getConfig();
  if (!config) return { ok: false, reason: "not_configured" };

  const response = await post(config, "Verifications", { To: phoneE164, Channel: "sms" });
  if (response.ok) return { ok: true };

  const error = await readTwilioError(response);
  console.error("[auth] Twilio start failed", { status: response.status, ...error });
  // 60200 invalid parameter, 21211/21614 invalid or non-mobile number,
  // 60410 number blocked by Fraud Guard / geo permissions.
  if (error.code === 60200 || error.code === 21211 || error.code === 21614 || error.code === 60410) {
    return { ok: false, reason: "invalid_number" };
  }
  if (response.status === 429 || error.code === 60203) {
    return { ok: false, reason: "rate_limited" };
  }
  // 21608: the account can only text verified numbers until its Trust Hub
  // Primary Customer Profile is approved. Not the player's fault.
  if (error.code === 21608) {
    return { ok: false, reason: "account_restricted" };
  }
  return { ok: false, reason: "failed" };
};

export const checkVerification = async (
  phoneE164: string,
  code: string
): Promise<CheckResult> => {
  if (isDevBypass()) {
    return { ok: true, approved: code === DEV_OTP_CODE };
  }
  const config = getConfig();
  if (!config) return { ok: false, reason: "not_configured" };

  const response = await post(config, "VerificationCheck", { To: phoneE164, Code: code });
  if (response.ok) {
    const data = (await response.json()) as { status?: string };
    return { ok: true, approved: data.status === "approved" };
  }

  const error = await readTwilioError(response);
  // 404 / 20404: no pending verification, i.e. expired, already used, or
  // too many wrong attempts.
  if (response.status === 404 || error.code === 20404) {
    return { ok: false, reason: "expired" };
  }
  if (response.status === 429 || error.code === 60202) {
    return { ok: false, reason: "rate_limited" };
  }
  console.error("[auth] Twilio check failed", { status: response.status, ...error });
  return { ok: false, reason: "failed" };
};
