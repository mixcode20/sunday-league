import { NextResponse } from "next/server";
import { listPlayersWithGamesPlayed } from "@/lib/players";
import { supabaseServer } from "@/lib/supabase";

// The "Which player are you?" list, shown before any verification. Names and
// games are already public on the sheet and league; this adds only whether
// each name is claimed. Never the number.
//
// Most recent players first, so regulars find themselves at the top.
export async function GET() {
  const supabase = supabaseServer();
  const [roster, claims] = await Promise.all([
    listPlayersWithGamesPlayed(supabase, { activeOnly: true }),
    supabase.from("players").select("id").eq("archived", false).not("phone_e164", "is", null),
  ]);

  if (roster.error || claims.error) {
    return NextResponse.json({ error: "Failed to load players." }, { status: 500 });
  }

  const claimed = new Set((claims.data ?? []).map((row) => row.id as string));
  const players = (roster.data ?? [])
    .map((player) => ({
      id: player.id,
      first_name: player.first_name,
      last_name: player.last_name,
      games_played: player.games_played ?? 0,
      last_game_date: player.last_game_date ?? null,
      claimed: claimed.has(player.id),
    }))
    .sort((a, b) => {
      if (a.last_game_date !== b.last_game_date) {
        if (!a.last_game_date) return 1;
        if (!b.last_game_date) return -1;
        return a.last_game_date < b.last_game_date ? 1 : -1;
      }
      return b.games_played - a.games_played || a.first_name.localeCompare(b.first_name);
    });

  return NextResponse.json({ players }, { headers: { "Cache-Control": "private, no-store" } });
}
