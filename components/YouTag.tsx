"use client";

import { usePlayerAuth } from "@/components/PlayerAuthProvider";

// " (you)" after the signed-in player's own name, wherever names are listed.
// Renders nothing on the server and until /api/auth/me answers, so it never
// causes a hydration mismatch.
export default function YouTag({
  playerId,
  className = "",
}: {
  playerId: string | null | undefined;
  className?: string;
}) {
  const { player } = usePlayerAuth();
  if (!player || !playerId || player.id !== playerId) return null;
  return <span className={`font-normal opacity-70 ${className}`}> (you)</span>;
}
