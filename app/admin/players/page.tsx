import { Suspense } from "react";
import AdminPlayersClient from "@/components/AdminPlayersClient";
import { listPlayers } from "@/lib/players";
import { supabaseServer } from "@/lib/supabase";

// Request-time, not build-time. Without this the roster is prerendered into
// admin/players.html at build, so creating or archiving a player showed no
// change until the next deploy.
export const dynamic = "force-dynamic";

function PlayersSkeleton() {
  return (
    <div className="space-y-4">
      <div className="ui-skeleton h-28" />
      <div className="ui-skeleton h-64" />
    </div>
  );
}

async function PlayersData() {
  const supabase = supabaseServer();
  const [{ data: players }, { data: identity }] = await Promise.all([
    listPlayers(supabase),
    // Whether a number is linked, never the number itself: this page renders
    // for anyone, and the organiser view is only gated in the browser.
    supabase.from("players").select("id, avatar_url, phone_e164"),
  ]);
  const identityById = new Map(
    (identity ?? []).map((row) => [
      row.id as string,
      { avatar_url: (row.avatar_url as string | null) ?? null, phone_linked: Boolean(row.phone_e164) },
    ])
  );
  return (
    <AdminPlayersClient
      players={(players ?? []).map((player) => ({
        ...player,
        avatar_url: identityById.get(player.id)?.avatar_url ?? null,
        phone_linked: identityById.get(player.id)?.phone_linked ?? false,
      }))}
    />
  );
}

export default function AdminPlayersPage() {
  return (
    <Suspense fallback={<PlayersSkeleton />}>
      <PlayersData />
    </Suspense>
  );
}
