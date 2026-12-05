import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { deleteAvatarObject } from "@/lib/avatars";
import { destroySession, getSession, revokePlayerSessions } from "@/lib/auth/session";
import { checkFailureResponse } from "@/lib/auth/responses";
import { checkVerification } from "@/lib/auth/twilio";
import { supabaseServer } from "@/lib/supabase";

// "Delete my profile": removes the player's number and photo and signs out
// every device. The name and match history stay, because results and the
// league table are built from them; the name becomes claimable again.
// Requires the code from /api/auth/profile/delete-code: { code }.
export async function DELETE(request: Request) {
  const session = await getSession();
  if (!session?.player) {
    return NextResponse.json({ error: "You're not signed in." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const code = String(body?.code ?? "").replace(/\D/g, "");
  if (code.length < 4 || code.length > 10) {
    return NextResponse.json({ error: "Enter the code from the text." }, { status: 400 });
  }
  const checked = await checkVerification(session.phone, code);
  if (!checked.ok) return checkFailureResponse(checked);
  if (!checked.approved) {
    return NextResponse.json({ error: "Wrong code. Try again." }, { status: 400 });
  }

  const supabase = supabaseServer();
  const { error } = await supabase
    .from("players")
    .update({ phone_e164: null, phone_verified_at: null, avatar_url: null })
    .eq("id", session.player.id);
  if (error) {
    return NextResponse.json({ error: "Failed to delete profile." }, { status: 500 });
  }

  await deleteAvatarObject(supabase, session.player.avatar_url);
  await revokePlayerSessions(session.player.id);
  // The number's own code-request log goes too.
  await supabase.from("auth_otp_requests").delete().eq("phone_e164", session.phone);
  await destroySession();

  revalidatePath("/");
  revalidatePath("/admin/players");
  return NextResponse.json({ ok: true });
}
