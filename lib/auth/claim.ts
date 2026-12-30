import "server-only";

import type { SessionPlayer } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";
import type { Position } from "@/lib/positions";

// What the player chose before verifying: an existing name, or a new one.
export type ClaimIntent =
  | { playerId: string }
  | { firstName: string; lastName: string };

export type ClaimResult =
  | { ok: true; player: SessionPlayer }
  | { ok: false; status: number; error: string };

export const parseClaimIntent = (body: unknown): ClaimIntent | null => {
  const value = (body ?? {}) as Record<string, unknown>;
  if (typeof value.playerId === "string" && value.playerId) {
    return { playerId: value.playerId };
  }
  const firstName = String(value.firstName ?? "").trim();
  if (!firstName) return null;
  return { firstName, lastName: String(value.lastName ?? "").trim() };
};

const PLAYER_COLUMNS =
  "id, first_name, last_name, avatar_url, archived, primary_position, secondary_position";

const toSessionPlayer = (row: {
  id: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  archived: boolean | null;
  primary_position: string | null;
  secondary_position: string | null;
}): SessionPlayer => ({
  id: row.id,
  first_name: row.first_name,
  last_name: row.last_name,
  avatar_url: row.avatar_url ?? null,
  archived: Boolean(row.archived),
  primary_position: (row.primary_position as Position | null) ?? null,
  secondary_position: (row.secondary_position as Position | null) ?? null,
});

// Links a verified, not-yet-linked number to a player. Once linked, only an
// organiser can unlink it (or the player deletes their profile).
export const claimPlayer = async (phone: string, intent: ClaimIntent): Promise<ClaimResult> => {
  const supabase = supabaseServer();
  const verifiedAt = new Date().toISOString();

  if ("playerId" in intent) {
    // Conditional update: only succeeds while the player is still unclaimed,
    // so two people racing for the same name cannot both win.
    const { data, error } = await supabase
      .from("players")
      .update({ phone_e164: phone, phone_verified_at: verifiedAt })
      .eq("id", intent.playerId)
      .eq("archived", false)
      .is("phone_e164", null)
      .select(PLAYER_COLUMNS)
      .maybeSingle();

    if (error) {
      return error.code === "23505"
        ? { ok: false, status: 409, error: "This number is already linked to a player." }
        : { ok: false, status: 500, error: "Failed to claim player." };
    }
    if (!data) {
      return {
        ok: false,
        status: 409,
        error: "That name is linked to a different number. Ask the organiser if it's you.",
      };
    }
    return { ok: true, player: toSessionPlayer(data) };
  }

  const { firstName, lastName } = intent;
  if (firstName.length > 40 || lastName.length > 40) {
    return { ok: false, status: 400, error: "Name is too long." };
  }

  const { data, error } = await supabase
    .from("players")
    .insert({
      first_name: firstName,
      last_name: lastName,
      phone_e164: phone,
      phone_verified_at: verifiedAt,
    })
    .select(PLAYER_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        status: 409,
        error: error.message.includes("phone")
          ? "This number is already linked to a player."
          : "That name already exists. Pick it from the list instead.",
      };
    }
    return { ok: false, status: 500, error: "Failed to create player." };
  }
  return { ok: true, player: toSessionPlayer(data) };
};

// Throws on a database error: treating a failed lookup as "no player" would
// send a linked number down the claim path and report "linked to a different
// number".
export const findPlayerByPhone = async (phone: string): Promise<SessionPlayer | null> => {
  const { data, error } = await supabaseServer()
    .from("players")
    .select(PLAYER_COLUMNS)
    .eq("phone_e164", phone)
    .maybeSingle();
  if (error) throw new Error(`Failed to look up player by phone: ${error.message}`);
  return data ? toSessionPlayer(data) : null;
};
