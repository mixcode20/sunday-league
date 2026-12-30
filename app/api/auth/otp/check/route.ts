import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { claimPlayer, findPlayerByPhone, parseClaimIntent } from "@/lib/auth/claim";
import { toMeResponse } from "@/lib/auth/me";
import { normalizePhone } from "@/lib/auth/phone";
import { createSession, type SessionPlayer } from "@/lib/auth/session";
import { checkFailureResponse } from "@/lib/auth/responses";
import { checkVerification } from "@/lib/auth/twilio";

// Checks the code and, in the same step, links the name the player picked
// before verifying ({ intent: { playerId } | { firstName, lastName } }).
//
// - Number already linked: signs in as that player, whatever was picked, and
//   says so if it differs.
// - Number not linked: claims or creates the picked player.
// - Picked name belongs to another number: signed in but unlinked, so they
//   can pick again without another text.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const phone = normalizePhone(body?.phone ?? "");
  const code = String(body?.code ?? "").replace(/\D/g, "");
  const intent = parseClaimIntent(body?.intent);

  if (!phone || code.length < 4 || code.length > 10) {
    return NextResponse.json({ error: "Enter the code from the text." }, { status: 400 });
  }

  const result = await checkVerification(phone, code);
  if (!result.ok) return checkFailureResponse(result);

  if (!result.approved) {
    return NextResponse.json({ error: "Wrong code. Try again." }, { status: 400 });
  }

  let player: SessionPlayer | null;
  try {
    player = await findPlayerByPhone(phone);
  } catch {
    return NextResponse.json({ error: "Could not sign you in. Try again." }, { status: 500 });
  }
  let notice: string | null = null;
  let claimError: string | null = null;

  if (player) {
    const pickedOther =
      intent && ("playerId" in intent ? intent.playerId !== player.id : true);
    if (pickedOther) {
      notice = `This number is already linked to ${player.first_name}, so you're signed in as them.`;
    }
  } else if (intent) {
    const claimed = await claimPlayer(phone, intent);
    if (claimed.ok) {
      player = claimed.player;
      revalidatePath("/");
      revalidatePath("/admin/players");
    } else {
      claimError = claimed.error;
    }
  }

  const usable = player && !player.archived ? player : null;
  await createSession(phone, usable?.id ?? null);

  return NextResponse.json({
    ok: true,
    notice,
    claimError,
    me: toMeResponse({ id: "", phone, player: usable }),
  });
}
