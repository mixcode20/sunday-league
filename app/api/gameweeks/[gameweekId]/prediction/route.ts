import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { PLAYER_POSITIONS_TAG, PLAYER_STATS_TAG } from "@/lib/cacheTags";
import { predictGameweek } from "@/lib/prediction";
import { supabaseServer } from "@/lib/supabase";

// A locked game's prediction reads only that game's line-ups and the locked
// games before it, so it can't change until a gameweek is locked or deleted,
// which both invalidate PLAYER_STATS_TAG, or a player changes position. Open games (line-ups still moving)
// are computed fresh.
const cachedPrediction = (gameweekId: string) =>
  unstable_cache(
    () => predictGameweek(supabaseServer(), gameweekId),
    ["gameweek-prediction", gameweekId],
    // Same safety net as player stats, for edits made outside the app.
    { tags: [PLAYER_STATS_TAG, PLAYER_POSITIONS_TAG], revalidate: 3600 }
  )();

// Pre-match prediction for one gameweek, from games played before it only.
// null when there isn't enough history or both sides aren't picked yet.
export async function GET(
  _request: Request,
  context: { params: Promise<{ gameweekId: string }> }
) {
  const { gameweekId } = await context.params;
  const supabase = supabaseServer();
  const { data: gameweek } = await supabase
    .from("gameweeks")
    .select("status")
    .eq("id", gameweekId)
    .maybeSingle();
  const prediction =
    gameweek?.status === "locked"
      ? await cachedPrediction(gameweekId)
      : await predictGameweek(supabase, gameweekId);
  return NextResponse.json({ prediction });
}
