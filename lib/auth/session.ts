import "server-only";

import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { supabaseServer } from "@/lib/supabase";
import type { Position } from "@/lib/positions";

// One OTP buys a 90-day session. The cookie holds a random token; the database
// holds only its SHA-256, plus which phone passed OTP and (once claimed) which
// player that phone is.
const COOKIE_NAME = "footy_session";
const SESSION_DAYS = 90;
const SESSION_MAX_AGE_SECONDS = SESSION_DAYS * 24 * 60 * 60;

export type SessionPlayer = {
  id: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  archived: boolean;
  primary_position: Position | null;
  secondary_position: Position | null;
};

export type PlayerSession = {
  id: string;
  phone: string;
  player: SessionPlayer | null;
};

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const createSession = async (phoneE164: string, playerId: string | null) => {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  const { error } = await supabaseServer().from("player_sessions").insert({
    token_hash: hashToken(token),
    phone_e164: phoneE164,
    player_id: playerId,
    expires_at: expiresAt.toISOString(),
  });
  if (error) throw new Error(`Failed to create session: ${error.message}`);

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
};

// Reads the session from the request cookie. Returns null when signed out,
// expired, or revoked (e.g. the organiser unlinked the phone).
export const getSession = async (): Promise<PlayerSession | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  const { data, error } = await supabaseServer()
    .from("player_sessions")
    .select(
      "id, phone_e164, expires_at, player_id, players(id, first_name, last_name, avatar_url, archived, primary_position, secondary_position, phone_e164)"
    )
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (error || !data) return null;
  if (new Date(data.expires_at).getTime() <= Date.now()) return null;

  const joined = (Array.isArray(data.players) ? data.players[0] : data.players) as
    | (SessionPlayer & { phone_e164: string | null })
    | null
    | undefined;

  // The link is only valid while the player still carries this session's
  // number. An organiser unlink clears the number, which signs them out here.
  const player =
    joined && joined.phone_e164 === data.phone_e164
      ? {
          id: joined.id,
          first_name: joined.first_name,
          last_name: joined.last_name,
          avatar_url: joined.avatar_url ?? null,
          archived: Boolean(joined.archived),
          primary_position: joined.primary_position ?? null,
          secondary_position: joined.secondary_position ?? null,
        }
      : null;

  return { id: data.id, phone: data.phone_e164, player };
};

export const attachPlayerToSession = async (sessionId: string, playerId: string) => {
  const { error } = await supabaseServer()
    .from("player_sessions")
    .update({ player_id: playerId })
    .eq("id", sessionId);
  if (error) throw new Error(`Failed to attach player: ${error.message}`);
};

export const destroySession = async () => {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (token) {
    await supabaseServer().from("player_sessions").delete().eq("token_hash", hashToken(token));
  }
  cookieStore.delete(COOKIE_NAME);
};

// Organiser unlink: every device signed in as this player is signed out.
export const revokePlayerSessions = async (playerId: string) => {
  await supabaseServer().from("player_sessions").delete().eq("player_id", playerId);
};
