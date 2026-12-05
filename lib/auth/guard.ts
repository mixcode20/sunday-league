import "server-only";

import { NextResponse } from "next/server";
import { isOrganiserPinConfigured, verifyOrganiserPin } from "@/lib/organiser";
import { getSession } from "@/lib/auth/session";

// Who is making a request:
// - organiser: a valid PIN was sent, and may act on any player.
// - player: a signed-in, verified player, who may only act as themselves.
export type Actor =
  | { kind: "organiser" }
  | { kind: "player"; playerId: string };

export const AUTH_REQUIRED_CODE = "auth_required";

const authRequired = () =>
  NextResponse.json(
    {
      ok: false,
      code: AUTH_REQUIRED_CODE,
      error: "Verify your phone number to do that.",
      message: "Verify your phone number to do that.",
    },
    { status: 401 }
  );

const notYourPlayer = () =>
  NextResponse.json(
    {
      ok: false,
      code: "not_your_player",
      error: "You can only do that for yourself.",
      message: "You can only do that for yourself.",
    },
    { status: 403 }
  );

export const getActor = async (pin?: unknown): Promise<Actor | null> => {
  if (typeof pin === "string" && pin && isOrganiserPinConfigured() && verifyOrganiserPin(pin)) {
    return { kind: "organiser" };
  }
  const session = await getSession();
  if (session?.player && !session.player.archived) {
    return { kind: "player", playerId: session.player.id };
  }
  return null;
};

// For routes acting on one player: the organiser may name anyone, a player
// only themselves. Returns the player id to act on, or the error response.
export const requireActorFor = async (
  pin: unknown,
  playerId: unknown
): Promise<{ playerId: string; actor: Actor } | { response: NextResponse }> => {
  const actor = await getActor(pin);
  if (!actor) return { response: authRequired() };

  if (actor.kind === "organiser") {
    if (typeof playerId !== "string" || !playerId) {
      return {
        response: NextResponse.json(
          { ok: false, code: "missing_player", error: "playerId is required." },
          { status: 400 }
        ),
      };
    }
    return { playerId, actor };
  }

  // A player may omit playerId; if they send one it must be their own.
  if (typeof playerId === "string" && playerId && playerId !== actor.playerId) {
    return { response: notYourPlayer() };
  }
  return { playerId: actor.playerId, actor };
};

export const requireOrganiser = (pin: unknown): NextResponse | null => {
  if (!isOrganiserPinConfigured()) {
    return NextResponse.json({ error: "Organiser PIN is not configured." }, { status: 500 });
  }
  if (typeof pin !== "string" || !verifyOrganiserPin(pin)) {
    return NextResponse.json({ error: "Invalid PIN." }, { status: 401 });
  }
  return null;
};
