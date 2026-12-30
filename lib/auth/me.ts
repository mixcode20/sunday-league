import "server-only";

import type { PlayerSession } from "@/lib/auth/session";

import type { MeResponse } from "@/lib/types";

export type { MeResponse };

export const toMeResponse = (session: PlayerSession | null): MeResponse => ({
  verified: Boolean(session),
  player: session?.player
    ? {
        id: session.player.id,
        first_name: session.player.first_name,
        last_name: session.player.last_name,
        avatar_url: session.player.avatar_url,
        primary_position: session.player.primary_position,
        secondary_position: session.player.secondary_position,
      }
    : null,
});
