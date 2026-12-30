import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { claimPlayer, findPlayerByPhone, parseClaimIntent } from "@/lib/auth/claim";
import { toMeResponse } from "@/lib/auth/me";
import { attachPlayerToSession, getSession } from "@/lib/auth/session";

// For a number that is verified but not linked yet, e.g. the name picked
// before verifying turned out to belong to someone else. Picking again
// doesn't need another text.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (session.player) {
    return NextResponse.json(
      { error: "This number is already linked to a player." },
      { status: 409 }
    );
  }

  const intent = parseClaimIntent(await request.json().catch(() => null));
  if (!intent) {
    return NextResponse.json({ error: "Pick your name or add yourself." }, { status: 400 });
  }

  // The number may already be linked even though this session isn't (e.g. a
  // lookup failed when it was created). Link the session to that player
  // rather than claiming again.
  let linked;
  try {
    linked = await findPlayerByPhone(session.phone);
  } catch {
    return NextResponse.json({ error: "Could not link your number. Try again." }, { status: 500 });
  }
  if (linked) {
    if (linked.archived) {
      return NextResponse.json(
        { error: "This number's player is archived. Ask the organiser." },
        { status: 409 }
      );
    }
    await attachPlayerToSession(session.id, linked.id);
    return NextResponse.json({ ok: true, me: toMeResponse({ ...session, player: linked }) });
  }

  const claimed = await claimPlayer(session.phone, intent);
  if (!claimed.ok) {
    return NextResponse.json({ error: claimed.error }, { status: claimed.status });
  }

  await attachPlayerToSession(session.id, claimed.player.id);
  revalidatePath("/");
  revalidatePath("/admin/players");

  return NextResponse.json({
    ok: true,
    me: toMeResponse({ ...session, player: claimed.player }),
  });
}
