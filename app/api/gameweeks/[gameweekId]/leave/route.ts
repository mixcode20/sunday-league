import { NextRequest, NextResponse } from "next/server";
import { requireActorFor } from "@/lib/auth/guard";
import { supabaseServer } from "@/lib/supabase";

// Matches UNDO_WINDOW_MS in components/JoinSlots.tsx, plus a little slack for
// a tap that lands right at the end of the countdown.
const LEAVE_UNDO_WINDOW_MS = 5 * 60 * 1000 + 30 * 1000;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ gameweekId: string }> }
) {
  const { gameweekId } = await context.params;
  const body = await request.json().catch(() => null);

  // A signed-in player may only take themselves out; the organiser uses /kick.
  const access = await requireActorFor(body?.pin, body?.playerId);
  if ("response" in access) return access.response;
  const { playerId } = access;

  const supabase = supabaseServer();

  const { data: gameweek, error: gameweekError } = await supabase
    .from("gameweeks")
    .select("status")
    .eq("id", gameweekId)
    .single();

  if (gameweekError || !gameweek) {
    return NextResponse.json({ error: "Gameweek not found." }, { status: 404 });
  }

  if (gameweek.status !== "open") {
    return NextResponse.json(
      { error: "Gameweek is locked." },
      { status: 403 }
    );
  }

  // Players can undo a join for 5 minutes. After that they request removal and
  // the organiser decides, so a late drop-out is visible rather than silent.
  if (access.actor.kind === "player") {
    const { data: entry } = await supabase
      .from("gameweek_players")
      .select("created_at")
      .eq("gameweek_id", gameweekId)
      .eq("player_id", playerId)
      .maybeSingle();
    if (!entry) {
      return NextResponse.json({ error: "You're not in this game." }, { status: 404 });
    }
    if (Date.now() - new Date(entry.created_at).getTime() > LEAVE_UNDO_WINDOW_MS) {
      return NextResponse.json(
        { error: "The undo window has passed. Request removal instead." },
        { status: 403 }
      );
    }
  }

  const { error } = await supabase
    .from("gameweek_players")
    .delete()
    .eq("gameweek_id", gameweekId)
    .eq("player_id", playerId);

  if (error) {
    return NextResponse.json(
      { error: "Failed to leave gameweek." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
