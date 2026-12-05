import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { deleteAvatarObject, uploadAvatar } from "@/lib/avatars";
import { getSession } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase";

// A signed-in player sets (POST, multipart "file") or removes (DELETE) their
// own photo. The browser has already cropped and shrunk it to a small square.

const requirePlayer = async () => {
  const session = await getSession();
  if (!session?.player) {
    return {
      response: NextResponse.json({ error: "Verify your phone number first." }, { status: 401 }),
    };
  }
  return { player: session.player };
};

const revalidateAvatarViews = () => {
  revalidatePath("/");
  revalidatePath("/admin/players");
};

export async function POST(request: Request) {
  const auth = await requirePlayer();
  if ("response" in auth) return auth.response;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No photo received." }, { status: 400 });
  }

  const supabase = supabaseServer();
  const uploaded = await uploadAvatar(supabase, auth.player.id, file);
  if ("error" in uploaded) {
    return NextResponse.json({ error: uploaded.error }, { status: 400 });
  }

  const { error } = await supabase
    .from("players")
    .update({ avatar_url: uploaded.url })
    .eq("id", auth.player.id);
  if (error) {
    await deleteAvatarObject(supabase, uploaded.url);
    return NextResponse.json({ error: "Failed to save photo." }, { status: 500 });
  }

  await deleteAvatarObject(supabase, auth.player.avatar_url);
  revalidateAvatarViews();
  return NextResponse.json({ ok: true, avatar_url: uploaded.url });
}

export async function DELETE() {
  const auth = await requirePlayer();
  if ("response" in auth) return auth.response;

  const supabase = supabaseServer();
  const { error } = await supabase
    .from("players")
    .update({ avatar_url: null })
    .eq("id", auth.player.id);
  if (error) {
    return NextResponse.json({ error: "Failed to remove photo." }, { status: 500 });
  }

  await deleteAvatarObject(supabase, auth.player.avatar_url);
  revalidateAvatarViews();
  return NextResponse.json({ ok: true });
}
