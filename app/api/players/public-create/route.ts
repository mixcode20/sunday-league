import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase";
import { requireOrganiser } from "@/lib/auth/guard";

export async function POST(request: Request) {
  const { firstName, lastName, pin } = await request.json();

  // Players now create themselves through phone sign-in (/api/auth/claim), which
  // ties the new name to their number. This route is the organiser's shortcut
  // for adding someone straight onto the sheet.
  const denied = requireOrganiser(pin);
  if (denied) return denied;

  const trimmedFirst = String(firstName ?? "").trim();
  const trimmedLast = String(lastName ?? "").trim();

  if (!trimmedFirst) {
    return NextResponse.json(
      { error: "First name is required." },
      { status: 400 }
    );
  }

  const supabase = supabaseServer();
  const { data, error } = await supabase
    .from("players")
    .insert({ first_name: trimmedFirst, last_name: trimmedLast })
    .select("id, first_name, last_name")
    .single();

  if (error) {
    const message =
      error.code === "23505"
        ? "Player already exists."
        : "Failed to create player.";
    return NextResponse.json({ error: message }, { status: 409 });
  }

  return NextResponse.json({ player: data });
}
