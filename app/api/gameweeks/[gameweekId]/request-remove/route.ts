import { NextRequest, NextResponse } from "next/server";
import { requireActorFor } from "@/lib/auth/guard";
import { supabaseServer } from "@/lib/supabase";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ gameweekId: string }> }
) {
  const { gameweekId } = await context.params;
  const body = await request.json().catch(() => null);
  const cancel = Boolean(body?.cancel);

  const access = await requireActorFor(body?.pin, body?.playerId);
  if ("response" in access) return access.response;
  const { playerId } = access;

  const supabase = supabaseServer();
  const { error } = await supabase
    .from("gameweek_players")
    .update({ remove_requested: !cancel })
    .eq("gameweek_id", gameweekId)
    .eq("player_id", playerId);

  if (error) {
    return NextResponse.json(
      {
        error: cancel
          ? "Failed to cancel removal request."
          : "Failed to request removal.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
