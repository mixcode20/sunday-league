import { NextResponse } from "next/server";
import { predictGameweek } from "@/lib/prediction";
import { supabaseServer } from "@/lib/supabase";

// Pre-match prediction for one gameweek, from games played before it only.
// null when there isn't enough history or both sides aren't picked yet.
export async function GET(
  _request: Request,
  context: { params: Promise<{ gameweekId: string }> }
) {
  const { gameweekId } = await context.params;
  const prediction = await predictGameweek(supabaseServer(), gameweekId);
  return NextResponse.json({ prediction });
}
