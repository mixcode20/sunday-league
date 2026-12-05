// Phone numbers are stored and sent to Twilio in E.164 (+447700900123).
// Players type them however they like, usually in national format (07700
// 900123), so national numbers get the default country code.
//
// Shared by the sign-in form (live validation) and the server (the real
// check). NEXT_PUBLIC_ so both use the same default. Defaults to the UK.
export const DEFAULT_COUNTRY_CODE = (
  process.env.NEXT_PUBLIC_DEFAULT_PHONE_COUNTRY_CODE ?? "44"
).replace(/\D/g, "");

export type PhoneCheck =
  | { ok: true; e164: string }
  | { ok: false; reason: "empty" | "incomplete" | "too_long" | "not_mobile" | "invalid" };

export const checkPhone = (raw: string): PhoneCheck => {
  const trimmed = String(raw ?? "").trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return { ok: false, reason: "empty" };

  if (trimmed.startsWith("+")) {
    // Already international.
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = `${DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
  } else if (!(digits.startsWith(DEFAULT_COUNTRY_CODE) && digits.length > 10)) {
    // "7700 900123" typed after the +44 prefix shown in the form.
    digits = `${DEFAULT_COUNTRY_CODE}${digits}`;
  }

  // UK mobiles are +44 7xxx xxxxxx: exactly 10 digits after 44, starting 7.
  // Landlines cannot receive the code, so catch that before paying Twilio.
  if (digits.startsWith("44")) {
    // "+44 (0)7700 900123": the trunk 0 doesn't belong after the country code.
    const national = digits.slice(2).replace(/^0(?=\d{10}$)/, "");
    digits = `44${national}`;
    if (national.length < 10) return { ok: false, reason: "incomplete" };
    if (national.length > 10) return { ok: false, reason: "too_long" };
    if (!national.startsWith("7")) return { ok: false, reason: "not_mobile" };
    return { ok: true, e164: `+${digits}` };
  }

  // Elsewhere: E.164 allows 8 to 15 digits including the country code.
  if (digits.length < 8) return { ok: false, reason: "incomplete" };
  if (digits.length > 15) return { ok: false, reason: "too_long" };
  if (digits.startsWith("0")) return { ok: false, reason: "invalid" };
  return { ok: true, e164: `+${digits}` };
};

export const normalizePhone = (raw: string): string | null => {
  const result = checkPhone(raw);
  return result.ok ? result.e164 : null;
};

export const phoneErrorMessage = (reason: Exclude<PhoneCheck, { ok: true }>["reason"]) => {
  switch (reason) {
    case "empty":
      return "Enter your mobile number.";
    case "incomplete":
      return "That number looks too short.";
    case "too_long":
      return "That number looks too long.";
    case "not_mobile":
      return "Use a mobile number. UK mobiles start with 07.";
    default:
      return "Enter a valid mobile number.";
  }
};

// +447700900123 -> +44 7700 900123, for showing which number gets the text.
export const formatPhoneForDisplay = (e164: string) => {
  const match = e164.match(/^\+44(\d{4})(\d{6})$/);
  return match ? `+44 ${match[1]} ${match[2]}` : e164;
};
