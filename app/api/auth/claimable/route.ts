import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";

// The "Which player are you?" list, shown before any verification. Names are
// already public on the sheet; this adds only whether each is claimed, so a
// returning player picks their claimed name and a new one sees which are free.
// Never the number.
export async function GET() {
  const { data, error } = await supabaseServer()
    .from("players")
    .select("id, first_name, last_name, phone_e164")
    .eq("archived", false)
    .order("first_name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Failed to load players." }, { status: 500 });
  }

  return NextResponse.json(
    {
      players: (data ?? []).map((player) => ({
        id: player.id,
        first_name: player.first_name,
        last_name: player.last_name,
        claimed: Boolean(player.phone_e164),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
