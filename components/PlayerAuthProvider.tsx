"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { preload } from "swr";
import { fetcher } from "@/lib/swr";
import PlayerAuthSheet, { type SheetMode } from "@/components/PlayerAuthSheet";
import type { MePlayer, MeResponse } from "@/lib/types";
import { rememberLastSignedInPlayer } from "@/lib/lastSignedInPlayer";

export const ME_KEY = "/api/auth/me";

type PlayerAuthContextValue = {
  /** undefined while the first /api/auth/me is in flight. */
  me: MeResponse | undefined;
  player: MePlayer | null;
  /**
   * Resolves with the signed-in player, opening the phone sign-in sheet first
   * if needed. Resolves null if they close it without finishing.
   */
  requirePlayer: (
    reason?: string,
    options?: { onlyPlayerIds?: string[] }
  ) => Promise<MePlayer | null>;
  /** Opens the sheet on the account view (or sign-in when signed out). */
  openAccount: () => void;
  /** Re-reads the session, e.g. after a 401 says it expired or was revoked. */
  refreshMe: () => Promise<MeResponse | undefined>;
};

const PlayerAuthContext = createContext<PlayerAuthContextValue | null>(null);

export const usePlayerAuth = () => {
  const context = useContext(PlayerAuthContext);
  if (!context) throw new Error("PlayerAuthProvider is missing.");
  return context;
};

export default function PlayerAuthProvider({ children }: { children: React.ReactNode }) {
  const { data: me, mutate } = useSWR<MeResponse>(ME_KEY, fetcher, {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });
  const [sheet, setSheet] = useState<{
    mode: SheetMode;
    reason?: string;
    onlyPlayerIds?: string[];
  } | null>(null);
  const resolverRef = useRef<((player: MePlayer | null) => void) | null>(null);

  const settle = useCallback((player: MePlayer | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(player);
  }, []);

  const currentPlayer = me?.player ?? null;

  // Remember who signed in here; survives sign-out for the name list.
  const currentPlayerId = currentPlayer?.id ?? null;
  useEffect(() => {
    if (currentPlayerId) rememberLastSignedInPlayer(currentPlayerId);
  }, [currentPlayerId]);

  // Signed out: fetch the "Which player are you?" list once the page is idle,
  // so the sheet opens with names instead of a skeleton. ~10KB.
  const signedOut = me !== undefined && !me.player;
  useEffect(() => {
    if (!signedOut) return;
    const warm = () => void preload("/api/auth/claimable", fetcher);
    // Safari has no requestIdleCallback; a short delay does the same job.
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(warm, 1500);
    return () => clearTimeout(timer);
  }, [signedOut]);

  const requirePlayer = useCallback(
    (reason?: string, options?: { onlyPlayerIds?: string[] }) => {
      if (currentPlayer) return Promise.resolve(currentPlayer);
      // A second request while the sheet is open supersedes the first.
      settle(null);
      return new Promise<MePlayer | null>((resolve) => {
        resolverRef.current = resolve;
        setSheet({ mode: "sign-in", reason, onlyPlayerIds: options?.onlyPlayerIds });
      });
    },
    [currentPlayer, settle]
  );

  const openAccount = useCallback(() => {
    setSheet({ mode: currentPlayer ? "account" : "sign-in" });
  }, [currentPlayer]);

  const refreshMe = useCallback(() => mutate(), [mutate]);

  const handleClose = useCallback(() => {
    setSheet(null);
    settle(null);
  }, [settle]);

  const handleDone = useCallback(
    (player: MePlayer | null) => {
      setSheet(null);
      settle(player);
    },
    [settle]
  );

  const value = useMemo(
    () => ({ me, player: currentPlayer, requirePlayer, openAccount, refreshMe }),
    [me, currentPlayer, requirePlayer, openAccount, refreshMe]
  );

  return (
    <PlayerAuthContext.Provider value={value}>
      {children}
      {sheet ? (
        <PlayerAuthSheet
          mode={sheet.mode}
          reason={sheet.reason}
          onlyPlayerIds={sheet.onlyPlayerIds}
          me={me}
          onMeChange={(next) => mutate(next, { revalidate: false })}
          onClose={handleClose}
          onDone={handleDone}
        />
      ) : null}
    </PlayerAuthContext.Provider>
  );
}
