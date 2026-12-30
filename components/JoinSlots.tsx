"use client";

import YouTag from "@/components/YouTag";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import type { GameweekPlayer, MePlayer, Player } from "@/lib/types";
import Modal from "@/components/Modal";
import { useOrganiserMode } from "@/components/OrganiserModeProvider";
import { buildEntryPositionMap, capacityForFormat, getSubSlotPositions } from "@/lib/slots";
import { debugPerfEnabled } from "@/lib/swr";
import { usePlayerAuth } from "@/components/PlayerAuthProvider";
import PlayerAvatar from "@/components/PlayerAvatar";
import SelectCheck from "@/components/SelectCheck";
import { formatPlayerName, getWeeksSince } from "@/lib/utils";

type JoinSlotsProps = {
  isOpen: boolean;
  gameweekId?: string;
  gameDate?: string | null;
  players: Player[];
  entries: GameweekPlayer[];
  format?: string | null;
  /** Called on pointer/touch intent toward a slot, before the dropdown opens. */
  onRosterIntent?: () => void;
  /** False while the lazily-fetched roster is still in flight. */
  rosterLoaded?: boolean;
};

const UNDO_WINDOW_MS = 5 * 60 * 1000;

export default function JoinSlots({
  isOpen,
  gameweekId,
  gameDate,
  players,
  entries,
  format,
  onRosterIntent,
  rosterLoaded = true,
}: JoinSlotsProps) {
  const MAIN_CAPACITY = capacityForFormat(format);
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const { isUnlocked, organiserPin } = useOrganiserMode();
  // Players act only as themselves, once their phone is verified. The
  // organiser (PIN) can still add, move and remove anyone.
  const { player: me, requirePlayer, refreshMe } = usePlayerAuth();
  const [message, setMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const [newFirst, setNewFirst] = useState("");
  const [newLast, setNewLast] = useState("");
  const [playerSearch, setPlayerSearch] = useState("");
  // Organiser picker: tick several players, then add them all at once.
  const [selectedToAdd, setSelectedToAdd] = useState<string[]>([]);
  const [liveEntries, setLiveEntries] = useState<GameweekPlayer[]>(entries);
  const [openSlot, setOpenSlot] = useState<number | null>(null);
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  const [pendingPositions, setPendingPositions] = useState<Record<number, boolean>>({});
  const [optimisticByPosition, setOptimisticByPosition] = useState<
    Record<number, GameweekPlayer>
  >({});
  const [slotErrors, setSlotErrors] = useState<Record<number, string>>({});
  const [highlightedPosition, setHighlightedPosition] = useState<number | null>(null);
  // Short-lived banner pinned to the bottom of the screen.
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [subMovePrompt, setSubMovePrompt] = useState<{
    mainEntry: GameweekPlayer;
    suggestedSub: GameweekPlayer;
  } | null>(null);
  const debugJoinFlow =
    typeof window !== "undefined" &&
    process.env.NEXT_PUBLIC_DEBUG_JOIN_FLOW === "true";
  const formatLastSeenWeeksAgo = useCallback(
    (dateString?: string | null) => {
      const since = getWeeksSince(dateString, gameDate);
      if (!since) return "-";
      if (since.isMostRecent) return "Played last game";
      return `Played ${since.weeks} weeks ago`;
    },
    [gameDate]
  );

  const getLastSeenSortBucket = useCallback((dateString?: string | null) => {
    if (!dateString) return Number.MAX_SAFE_INTEGER;
    const label = formatLastSeenWeeksAgo(dateString);
    if (label === "-") return Number.MAX_SAFE_INTEGER;
    if (label === "Played last game") return 1;
    const match = label.match(/^Played (\d+) weeks ago$/);
    return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
  }, [formatLastSeenWeeksAgo]);

  // Re-sync from the server on every new entries prop. Done during render
  // rather than in an effect: the poll in GamePageClient delivers a fresh
  // array every 10s, and an effect made that two full renders each time.
  const [syncedEntries, setSyncedEntries] = useState(entries);
  if (syncedEntries !== entries) {
    setSyncedEntries(entries);
    setLiveEntries(entries);
  }

  // The undo countdown only needs a clock while the signed-in player's own
  // entry is inside its window.
  const myEntry = useMemo(
    () => (me ? liveEntries.find((entry) => entry.player_id === me.id) ?? null : null),
    [liveEntries, me]
  );
  // Already on the sheet: free slots are just information, not buttons.
  // The organiser still gets them to add other people.
  const freeSlotsReadOnly = Boolean(myEntry) && !isUnlocked;
  const myJoinedAt = myEntry?.created_at ? new Date(myEntry.created_at).getTime() : null;
  useEffect(() => {
    if (myJoinedAt === null || Date.now() - myJoinedAt > UNDO_WINDOW_MS) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [myJoinedAt]);

  useEffect(() => {
    if (highlightedPosition === null) return;
    const timeout = window.setTimeout(() => setHighlightedPosition(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [highlightedPosition]);

  useEffect(() => {
    if (!gameweekId) return;
    const interval = setInterval(async () => {
      const response = await fetch(`/api/gameweeks/${gameweekId}/entries`);
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data.entries)) {
        setLiveEntries(data.entries);
      }
    }, 10000);

    return () => clearInterval(interval);
  }, [gameweekId]);

  // Once a position exists in live data, any optimistic placeholder or error
  // for it is obsolete. Filtering here keeps that a pure derivation rather
  // than a setState-in-effect that costs an extra render per poll.
  const livePositions = useMemo(
    () => new Set(liveEntries.map((entry) => entry.position)),
    [liveEntries]
  );

  const activeOptimisticByPosition = useMemo(() => {
    const next: Record<number, GameweekPlayer> = {};
    Object.entries(optimisticByPosition).forEach(([key, entry]) => {
      if (!livePositions.has(Number(key))) next[Number(key)] = entry;
    });
    return next;
  }, [optimisticByPosition, livePositions]);

  const activeSlotErrors = useMemo(() => {
    const next: Record<number, string> = {};
    Object.entries(slotErrors).forEach(([key, message]) => {
      if (message && !livePositions.has(Number(key))) next[Number(key)] = message;
    });
    return next;
  }, [slotErrors, livePositions]);

  const { positionMap: basePositionMap, diagnostics } = useMemo(
    () => buildEntryPositionMap(liveEntries),
    [liveEntries]
  );

  useEffect(() => {
    if (!debugPerfEnabled) return;
    if (diagnostics.invalidEntries.length === 0 && diagnostics.duplicatePositions.length === 0) {
      return;
    }
    console.warn("[join-slots] slot data issues", {
      gameweekId,
      invalidPositions: diagnostics.invalidEntries.map((entry) => ({
        id: entry.id,
        player_id: entry.player_id,
        position: entry.position,
      })),
      duplicatePositions: diagnostics.duplicatePositions,
    });
  }, [diagnostics, gameweekId]);

  const mergedPositionMap = useMemo(() => {
    const next: Record<number, GameweekPlayer> = { ...basePositionMap };
    Object.values(activeOptimisticByPosition).forEach((entry) => {
      if (!next[entry.position]) {
        next[entry.position] = entry;
      }
    });
    return next;
  }, [basePositionMap, activeOptimisticByPosition]);

  const slotEntries = useMemo(() => {
    const mainSlots = Array.from(
      { length: MAIN_CAPACITY },
      (_, index) => mergedPositionMap[index + 1] ?? null
    );
    const subPositions = getSubSlotPositions(mergedPositionMap, MAIN_CAPACITY);
    const subsSlots = subPositions.map((position) => mergedPositionMap[position] ?? null);
    return { mainSlots, subsSlots, subPositions };
  }, [mergedPositionMap, MAIN_CAPACITY]);
  const isSlotPending = (position: number) => Boolean(pendingPositions[position]);

  const getNextAvailableMainSlot = (assumeEmptyPosition?: number) => {
    for (let position = 1; position <= MAIN_CAPACITY; position += 1) {
      if (position === assumeEmptyPosition) {
        return position;
      }
      if (!mergedPositionMap[position]) {
        return position;
      }
    }
    return null;
  };

  const resolveJoinTargetSlot = (requestedPosition: number) => {
    if (requestedPosition > MAIN_CAPACITY) {
      const nextMain = getNextAvailableMainSlot();
      if (typeof nextMain === "number") {
        return { position: nextMain, movedToMain: true };
      }
    }
    return { position: requestedPosition, movedToMain: false };
  };

  const getEarliestSubEntry = () => {
    for (let index = 0; index < slotEntries.subsSlots.length; index += 1) {
      const entry = slotEntries.subsSlots[index];
      if (entry) {
        return entry;
      }
    }
    return null;
  };

  const openSlotTitle = useMemo(() => {
    if (openSlot === null) return "";
    if (openSlot <= MAIN_CAPACITY) {
      return `Player #${openSlot}`;
    }
    const subIndex = slotEntries.subPositions.indexOf(openSlot);
    const subNumber = subIndex >= 0 ? subIndex + 1 : openSlot - MAIN_CAPACITY;
    return `Sub #${subNumber}`;
  }, [openSlot, slotEntries.subPositions, MAIN_CAPACITY]);

  const refreshEntries = async () => {
    if (!gameweekId) return;
    const response = await fetch(`/api/gameweeks/${gameweekId}/entries`);
    if (!response.ok) return;
    const data = await response.json();
    if (Array.isArray(data.entries)) {
      setLiveEntries(data.entries);
    }
  };

  const joinPlayer = async (playerId: string, position?: number, knownPlayer?: Player) => {
    if (!gameweekId || typeof position !== "number") {
      return { ok: false, error: "Missing position." };
    }
    if (pendingPositions[position]) {
      return { ok: false, error: "Slot already pending." };
    }

    setMessage("");
    setSlotErrors((prev) => ({ ...prev, [position]: "" }));
    setHighlightedPosition(null);

    setPendingPositions((prev) => ({ ...prev, [position]: true }));
    const player = knownPlayer ?? players.find((item) => item.id === playerId);
    if (player) {
      setOptimisticByPosition((prev) => ({
        ...prev,
        [position]: {
          id: `optimistic-${playerId}-${position}`,
          gameweek_id: gameweekId,
          player_id: playerId,
          team: "subs",
          position,
          remove_requested: false,
          created_at: new Date().toISOString(),
          players: player,
        },
      }));
    }

    if (debugJoinFlow) {
      console.info("[join-flow] client claim request", {
        gameweekId,
        playerId,
        position,
      });
    }

    try {
      const response = await fetch(`/api/gameweeks/${gameweekId}/slots/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_id: playerId,
          position,
          pin: isUnlocked ? organiserPin : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        // Session expired or was revoked since the page loaded.
        if (data?.code === "auth_required") void refreshMe();
        const apiMessage =
          typeof data?.message === "string"
            ? data.message
            : typeof data?.error === "string"
              ? data.error
              : "Could not join.";
        const details = typeof data?.details === "string" ? data.details : "";
        const hint = typeof data?.hint === "string" ? data.hint : "";
        const errorMessage =
          data?.code === "player_already_signed_up" &&
          typeof data?.existing_position === "number"
            ? `You are already in slot ${data.existing_position}.`
            : [apiMessage, details, hint].filter(Boolean).join(" ");
        if (
          data?.code === "player_already_signed_up" &&
          typeof data?.existing_position === "number"
        ) {
          showAlreadyIn(data.existing_position);
        } else {
          setSlotErrors((prev) => ({ ...prev, [position]: errorMessage }));
        }
        setOptimisticByPosition((prev) => {
          const next = { ...prev };
          delete next[position];
          return next;
        });
        if (debugJoinFlow) {
          console.info("[join-flow] client claim error", {
            gameweekId,
            playerId,
            position,
            data,
          });
        }
        if (Array.isArray(data?.entries)) {
          setLiveEntries(data.entries);
        } else {
          await refreshEntries();
        }
        return { ok: false, error: errorMessage, existingPosition: data?.existing_position };
      }

      if (debugJoinFlow) {
        console.info("[join-flow] client claim success", {
          gameweekId,
          playerId,
          position,
        });
      }
      if (Array.isArray(data?.entries)) {
        setLiveEntries(data.entries);
      } else {
        await refreshEntries();
      }
      router.refresh();
      return { ok: true };
    } catch {
      const errorMessage = "Could not join.";
      setSlotErrors((prev) => ({ ...prev, [position]: errorMessage }));
      setOptimisticByPosition((prev) => {
        const next = { ...prev };
        delete next[position];
        return next;
      });
      await refreshEntries();
      return { ok: false, error: errorMessage };
    } finally {
      setPendingPositions((prev) => {
        const next = { ...prev };
        delete next[position];
        return next;
      });
    }
  };

  const leavePlayer = async (playerId: string) => {
    if (!gameweekId) return false;
    setMessage("");
    setLiveEntries((prev) => prev.filter((entry) => entry.player_id !== playerId));
    const response = await fetch(`/api/gameweeks/${gameweekId}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId }),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? "Could not remove.");
      router.refresh();
      await refreshEntries();
      return false;
    }
    await refreshEntries();
    router.refresh();
    return true;
  };

  const removeFromGame = async (playerId: string) => {
    if (!gameweekId) return false;
    if (!organiserPin) {
      setMessage("Organiser PIN required.");
      return false;
    }
    setMessage("");
    setLiveEntries((prev) => prev.filter((entry) => entry.player_id !== playerId));
    const response = await fetch(`/api/gameweeks/${gameweekId}/kick`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, pin: organiserPin }),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? "Could not remove.");
      router.refresh();
      await refreshEntries();
      return false;
    }
    await refreshEntries();
    router.refresh();
    return true;
  };

  const movePlayerToPosition = async (playerId: string, position: number) => {
    if (!gameweekId) return false;
    setMessage("");
    setPendingPositions((prev) => ({ ...prev, [position]: true }));
    setLiveEntries((prev) =>
      prev.map((entry) =>
        entry.player_id === playerId ? { ...entry, position } : entry
      )
    );
    try {
      const response = await fetch(`/api/gameweeks/${gameweekId}/slots/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, position, pin: organiserPin }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error ?? "Could not move player.");
        await refreshEntries();
        return false;
      }
      await refreshEntries();
      router.refresh();
      return true;
    } catch {
      setMessage("Could not move player.");
      await refreshEntries();
      return false;
    } finally {
      setPendingPositions((prev) => {
        const next = { ...prev };
        delete next[position];
        return next;
      });
    }
  };

  const requestRemoval = async (playerId: string) => {
    if (!gameweekId) return;
    setMessage("");
    setLiveEntries((prev) =>
      prev.map((entry) =>
        entry.player_id === playerId
          ? { ...entry, remove_requested: true }
          : entry
      )
    );
    const response = await fetch(
      `/api/gameweeks/${gameweekId}/request-remove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId }),
      }
    );
    if (!response.ok) {
      setMessage("Could not request removal.");
      router.refresh();
      await refreshEntries();
      return;
    }
    await refreshEntries();
  };

  const cancelRemovalRequest = async (playerId: string) => {
    if (!gameweekId) return;
    setMessage("");
    setLiveEntries((prev) =>
      prev.map((entry) =>
        entry.player_id === playerId
          ? { ...entry, remove_requested: false }
          : entry
      )
    );
    const response = await fetch(
      `/api/gameweeks/${gameweekId}/request-remove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, cancel: true }),
      }
    );
    if (!response.ok) {
      setMessage("Could not cancel removal request.");
      router.refresh();
      await refreshEntries();
      return;
    }
    await refreshEntries();
  };

  const clearRemovalRequest = async (playerId: string) => {
    if (!gameweekId) return;
    if (!organiserPin) {
      setMessage("Organiser PIN required.");
      return;
    }
    setMessage("");
    setLiveEntries((prev) =>
      prev.map((entry) =>
        entry.player_id === playerId
          ? { ...entry, remove_requested: false }
          : entry
      )
    );
    const response = await fetch(
      `/api/gameweeks/${gameweekId}/clear-remove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, pin: organiserPin }),
      }
    );
    if (!response.ok) {
      setMessage("Could not clear removal request.");
      router.refresh();
      await refreshEntries();
      return;
    }
    await refreshEntries();
  };

  const handleCancelRemoval = async (playerId: string) => {
    if (isUnlocked) {
      await clearRemovalRequest(playerId);
      return;
    }
    await cancelRemovalRequest(playerId);
  };

  const createPlayer = async () => {
    setMessage("");
    const response = await fetch("/api/players/public-create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: newFirst, lastName: newLast, pin: organiserPin }),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? "Could not create player.");
      return;
    }
    setCreating(false);
    setNewFirst("");
    setNewLast("");
    // The roster is its own unpolled SWR key now, so it needs invalidating.
    void globalMutate("/api/players/roster");
    if (data.player?.id && typeof pendingSlot === "number") {
      await joinPlayer(data.player.id, pendingSlot);
    } else {
      router.refresh();
    }
  };

  const filledPlayerIds = useMemo(() => {
    const ids = new Set(liveEntries.map((entry) => entry.player_id));
    Object.values(optimisticByPosition).forEach((entry) => ids.add(entry.player_id));
    return ids;
  }, [liveEntries, optimisticByPosition]);
  const availablePlayers = useMemo(
    () =>
      players
        .filter((player) => !filledPlayerIds.has(player.id))
        .sort((a, b) => {
          const lastSeenComparison =
            getLastSeenSortBucket(a.last_game_date) - getLastSeenSortBucket(b.last_game_date);
          if (lastSeenComparison !== 0) {
            return lastSeenComparison;
          }

          const firstNameComparison = a.first_name.localeCompare(b.first_name);
          if (firstNameComparison !== 0) {
            return firstNameComparison;
          }

          return formatPlayerName(a).localeCompare(formatPlayerName(b));
        }),
    [filledPlayerIds, getLastSeenSortBucket, players]
  );
  const filteredAvailablePlayers = useMemo(
    () =>
      availablePlayers.filter((player) =>
        formatPlayerName(player).toLowerCase().includes(playerSearch.trim().toLowerCase())
      ),
    [availablePlayers, playerSearch]
  );

  const openDropdown = (slotIndex: number) => {
    if (!isOpen || isSlotPending(slotIndex)) return;
    if (!isUnlocked) {
      void joinAsMe(slotIndex);
      return;
    }
    setPlayerSearch("");
    setSelectedToAdd([]);
    setOpenSlot(slotIndex);
  };

  // Already on the sheet: glide to their slot, highlight it, and say so in a
  // banner that clears itself after 3 seconds.
  const showAlreadyIn = (position: number) => {
    setHighlightedPosition(position);
    document
      .querySelector(`[data-slot-position="${position}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setToast(`You're already in slot ${position}.`);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3000);
  };

  // A player tapping a free slot joins as themselves: no name picker, so
  // nobody can put someone else down. The first tap signs them in.
  const joinAsMe = async (slotIndex: number) => {
    const signedIn: MePlayer | null =
      me ?? (await requirePlayer("Sign in to grab a spot."));
    if (!signedIn) return;
    const existing = liveEntries.find((entry) => entry.player_id === signedIn.id);
    if (existing) {
      showAlreadyIn(existing.position);
      return;
    }
    const { position: targetSlot, movedToMain } = resolveJoinTargetSlot(slotIndex);
    if (movedToMain) {
      setMessage(`Moved into Player #${targetSlot} (main slots fill first)`);
    }
    await joinPlayer(signedIn.id, targetSlot, { ...signedIn, archived: false });
  };

  const toggleSelectedToAdd = (playerId: string) => {
    setSelectedToAdd((current) =>
      current.includes(playerId)
        ? current.filter((id) => id !== playerId)
        : [...current, playerId]
    );
  };

  // Adds every ticked player. The first goes in the tapped slot (or the first
  // free main slot, as for a single add); the rest take the lowest free slots
  // after it, so main slots fill before subs.
  const addSelectedPlayers = async () => {
    if (openSlot === null || selectedToAdd.length === 0) return;
    const { position: firstSlot } = resolveJoinTargetSlot(openSlot);
    const used = new Set(
      Object.keys(mergedPositionMap).map((key) => Number(key))
    );
    const positions: number[] = [firstSlot];
    used.add(firstSlot);
    let candidate = 1;
    while (positions.length < selectedToAdd.length) {
      if (!used.has(candidate)) {
        positions.push(candidate);
        used.add(candidate);
      }
      candidate += 1;
    }

    const toAdd = selectedToAdd;
    setOpenSlot(null);
    setSelectedToAdd([]);
    const results = await Promise.all(
      toAdd.map((playerId, index) => joinPlayer(playerId, positions[index]))
    );
    const failed = results.filter((result) => !result.ok).length;
    setMessage(
      failed === 0
        ? `Added ${toAdd.length} player${toAdd.length === 1 ? "" : "s"}.`
        : `Added ${toAdd.length - failed} of ${toAdd.length}. ${failed} couldn't be added; see the slots below.`
    );
  };

  const handleAddNew = () => {
    if (openSlot === null || isSlotPending(openSlot)) return;
    const { position: targetSlot, movedToMain } = resolveJoinTargetSlot(openSlot);
    if (movedToMain) {
      setMessage(`Moved into Player #${targetSlot} (main slots fill first)`);
    }
    setPendingSlot(targetSlot);
    setOpenSlot(null);
    setCreating(true);
  };

  const getSessionState = (entry: GameweekPlayer) => {
    const isCookieOwner = Boolean(me && entry.player_id === me.id);
    if (!isCookieOwner) {
      return { isOwner: false, withinUndo: false, isCookieOwner };
    }
    const joinedAt = entry.created_at ? new Date(entry.created_at).getTime() : NaN;
    return {
      isOwner: true,
      withinUndo: Number.isFinite(joinedAt) && now - joinedAt <= UNDO_WINDOW_MS,
      isCookieOwner,
    };
  };

  const handleOrganiserRemove = (entry: GameweekPlayer) => {
    if (entry.position <= MAIN_CAPACITY) {
      const suggested = getEarliestSubEntry();
      if (suggested) {
        setSubMovePrompt({
          mainEntry: entry,
          suggestedSub: suggested,
        });
        return;
      }
    }
    void removeFromGame(entry.player_id);
  };

  const handleMovePromptYes = async () => {
    if (!subMovePrompt) return;
    const { mainEntry, suggestedSub } = subMovePrompt;
    const targetPosition = getNextAvailableMainSlot(mainEntry.position);
    setSubMovePrompt(null);
    if (!targetPosition) {
      await refreshEntries();
      return;
    }
    const removed = await removeFromGame(mainEntry.player_id);
    if (!removed) return;
    const moved = await movePlayerToPosition(suggestedSub.player_id, targetPosition);
    if (moved) {
      setMessage(
        `Moved ${formatPlayerName(suggestedSub.players)} into Player #${targetPosition}.`
      );
    }
  };

  const handleMovePromptNo = async () => {
    if (!subMovePrompt) return;
    const { mainEntry } = subMovePrompt;
    setSubMovePrompt(null);
    await removeFromGame(mainEntry.player_id);
  };

  const userIcon = (className: string) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="3.5" />
    </svg>
  );

  const plusIcon = (className: string) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );

  const checkIcon = (className: string) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="m7 12.5 3.1 3.1L17 8.8" />
    </svg>
  );

  const searchIcon = (className: string) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );

  return (
    <div className="space-y-4">
      {rosterLoaded && players.length === 0 ? (
        <div className="ui-empty p-4 text-sm">
          No players yet. Use “+ New player” to add the first name.
        </div>
      ) : null}

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+16px)] z-50 flex justify-center px-4">
          <p
            role="status"
            className="ui-banner ui-banner-warning max-w-md bg-[#fdf3e1] shadow-[0_8px_24px_rgba(15,61,52,0.18)]"
            style={{ animation: "ui-fade-in 200ms ease-out" }}
          >
            {toast}
          </p>
        </div>
      ) : null}

      {message ? (
        <p className="ui-banner ui-banner-warning">
          {message}
        </p>
      ) : null}

      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3">
          {slotEntries.mainSlots.map((entry, index) => {
            const slotPosition = index + 1;
            const sessionState = entry ? getSessionState(entry) : null;
            const canUndo = Boolean(
              sessionState?.isOwner && sessionState?.withinUndo && !entry?.remove_requested
            );
            const canRequestRemoval = Boolean(
              sessionState?.isCookieOwner && !canUndo && !entry?.remove_requested
            );
            const canCancelRemoval = Boolean(
              entry?.remove_requested && (isUnlocked || sessionState?.isCookieOwner)
            );
            const isHighlighted = highlightedPosition === slotPosition;
            const slotError = activeSlotErrors[slotPosition];
            const isPending = isSlotPending(slotPosition);
            const isOptimistic = Boolean(
              entry && typeof entry.id === "string" && entry.id.startsWith("optimistic-")
            );
            return (
              <div
                key={`main-${index}`}
                data-slot-position={slotPosition}
                className={`relative flex min-h-[60px] flex-col rounded-[8px] border px-4 py-2 text-xs ${
                  entry?.remove_requested
                    ? "border-[rgba(229,72,77,0.18)] bg-[rgba(229,72,77,0.08)] text-[var(--color-danger)]"
                    : entry
                      ? "ui-slot-filled"
                      : "border-[var(--color-border)] bg-white text-[var(--color-text-secondary)]"
                } justify-center ${
                  isHighlighted ? "ring-2 ring-amber-400" : ""
                } ${isPending ? "opacity-80" : ""}`}
              >
                {entry ? (
                  <>
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 text-right text-base font-medium leading-none text-[var(--color-text-secondary)]">
                        {index + 1}.
                      </span>
                      {entry.players?.avatar_url ? (
                        <PlayerAvatar player={entry.players} className="h-7 w-7" />
                      ) : (
                        <span
                          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                            entry.remove_requested
                              ? "bg-[rgba(229,72,77,0.1)] text-[var(--color-danger)]"
                              : "bg-[rgba(31,122,99,0.12)] text-[var(--color-primary-dark)]"
                          }`}
                        >
                          {userIcon("h-4 w-4")}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 items-center">
                        <span
                          className={`min-w-0 truncate text-[14px] font-medium leading-none ${
                            entry.remove_requested ? "text-[var(--color-danger)]" : "text-[var(--color-text)]"
                          }`}
                        >
                          {formatPlayerName(entry.players)}
                          <YouTag playerId={entry.player_id} />
                        </span>
                      </span>
                      {entry.remove_requested ? (
                        <span className="ml-auto shrink-0 rounded-full border border-[rgba(229,72,77,0.18)] bg-[rgba(229,72,77,0.08)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-danger)]">
                          {isUnlocked ? "Remove me" : "Removal requested"}
                        </span>
                      ) : null}
                      {isOpen && isUnlocked ? (
                          <button
                            type="button"
                            onClick={() => handleOrganiserRemove(entry)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--color-danger)] bg-[var(--color-danger)] text-sm font-semibold leading-none text-white shadow-[0_6px_16px_rgba(229,72,77,0.22)]"
                            aria-label="Remove from game"
                            disabled={isSlotPending(entry.position)}
                          >
                          ×
                        </button>
                      ) : isOpen && canCancelRemoval ? (
                        <button
                          type="button"
                          onClick={() => handleCancelRemoval(entry.player_id)}
                          className="shrink-0 text-xs font-semibold text-[var(--color-text-secondary)]"
                          disabled={isSlotPending(entry.position)}
                        >
                          Cancel
                        </button>
                      ) : isOpen && canUndo ? (
                        <button
                          type="button"
                          onClick={() => leavePlayer(entry.player_id)}
                          className="shrink-0 text-xs font-semibold text-[var(--color-text-secondary)]"
                          disabled={isSlotPending(entry.position)}
                        >
                          Undo
                        </button>
                      ) : isOpen && canRequestRemoval ? (
                        <button
                          type="button"
                          onClick={() => requestRemoval(entry.player_id)}
                          className="shrink-0 text-xs font-semibold text-[var(--color-danger)]"
                          disabled={isSlotPending(entry.position)}
                        >
                          Remove me
                        </button>
                      ) : null}
                      {!entry.remove_requested ? (
                        <span
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-white"
                          aria-hidden="true"
                        >
                          {checkIcon("h-[13px] w-[13px]")}
                        </span>
                      ) : null}
                    </div>
                    {isPending && isOptimistic ? (
                      <span className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                        Claiming...
                      </span>
                    ) : null}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => openDropdown(index + 1)}
                    className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-default"
                    onPointerEnter={onRosterIntent}
                    onTouchStart={onRosterIntent}
                    data-slot-trigger
                    aria-label="Add player"
                    disabled={freeSlotsReadOnly || isSlotPending(index + 1)}
                  >
                    <span className="inline-flex min-w-0 items-center gap-3">
                      <span className="w-7 text-right text-base font-medium leading-none text-[var(--color-text-secondary)]">
                        {index + 1}.
                      </span>
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[rgba(15,61,52,0.08)] text-[var(--color-text-secondary)]">
                        {userIcon("h-4 w-4")}
                      </span>
                      <span className="truncate text-[14px] font-medium leading-none text-[var(--color-text-secondary)]">
                        Free space
                      </span>
                    </span>
                    {freeSlotsReadOnly ? null : (
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[rgba(15,61,52,0.04)] text-[var(--color-text-secondary)]">
                        {plusIcon("h-[13px] w-[13px]")}
                      </span>
                    )}
                  </button>
                )}

                {slotError ? (
                  <p className="mt-2 text-[11px] font-semibold text-[var(--color-warning)]">
                    {slotError}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div>
          <p className="ui-kicker">Subs</p>
          <div className="mt-2 grid grid-cols-1 gap-3">
            {slotEntries.subsSlots.map((entry, index) => {
              const slotPosition = slotEntries.subPositions[index];
              const sessionState = entry ? getSessionState(entry) : null;
              const canUndo = Boolean(
                sessionState?.isOwner && sessionState?.withinUndo && !entry?.remove_requested
              );
              const canRequestRemoval = Boolean(
                sessionState?.isCookieOwner && !canUndo && !entry?.remove_requested
              );
              const canCancelRemoval = Boolean(
                entry?.remove_requested && (isUnlocked || sessionState?.isCookieOwner)
              );
              const isHighlighted = highlightedPosition === slotPosition;
              const slotError = activeSlotErrors[slotPosition];
              const isPending = isSlotPending(slotPosition);
              const isOptimistic = Boolean(
                entry && typeof entry.id === "string" && entry.id.startsWith("optimistic-")
              );
              return (
                <div
                  key={`sub-${slotPosition}`}
                  data-slot-position={slotPosition}
                  className={`relative flex min-h-[60px] flex-col rounded-[8px] border px-4 py-2 text-xs ${
                    entry?.remove_requested
                      ? "border-[rgba(229,72,77,0.18)] bg-[rgba(229,72,77,0.08)] text-[var(--color-danger)]"
                      : entry
                        ? "ui-slot-filled"
                        : "border-[var(--color-border)] bg-white text-[var(--color-text-secondary)]"
                  } justify-center ${
                    isHighlighted ? "ring-2 ring-amber-400" : ""
                  } ${isPending ? "opacity-80" : ""}`}
                >
                  {entry ? (
                    <>
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 text-right text-base font-medium leading-none text-[var(--color-text-secondary)]">
                          {slotPosition}.
                        </span>
                        {entry.players?.avatar_url ? (
                          <PlayerAvatar player={entry.players} className="h-7 w-7" />
                        ) : (
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                              entry.remove_requested
                                ? "bg-[rgba(229,72,77,0.1)] text-[var(--color-danger)]"
                                : "bg-[rgba(31,122,99,0.12)] text-[var(--color-primary-dark)]"
                            }`}
                          >
                            {userIcon("h-4 w-4")}
                          </span>
                        )}
                        <span className="flex min-w-0 flex-1 items-center">
                          <span
                            className={`min-w-0 truncate text-[14px] font-medium leading-none ${
                              entry.remove_requested ? "text-[var(--color-danger)]" : "text-[var(--color-text)]"
                            }`}
                          >
                            {formatPlayerName(entry.players)}
                          <YouTag playerId={entry.player_id} />
                          </span>
                        </span>
                        {entry.remove_requested ? (
                          <span className="ml-auto shrink-0 rounded-full border border-[rgba(229,72,77,0.18)] bg-[rgba(229,72,77,0.08)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-danger)]">
                            {isUnlocked ? "Remove me" : "Removal requested"}
                          </span>
                        ) : null}
                        {isOpen && isUnlocked ? (
                          <button
                            type="button"
                            onClick={() =>
                              entry.position <= MAIN_CAPACITY
                                ? handleOrganiserRemove(entry)
                                : removeFromGame(entry.player_id)
                            }
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--color-danger)] bg-[var(--color-danger)] text-sm font-semibold leading-none text-white shadow-[0_6px_16px_rgba(229,72,77,0.22)]"
                            aria-label="Remove from game"
                            disabled={isSlotPending(entry.position)}
                          >
                            ×
                          </button>
                        ) : isOpen && canCancelRemoval ? (
                          <button
                            type="button"
                            onClick={() => handleCancelRemoval(entry.player_id)}
                            className="shrink-0 text-xs font-semibold text-[var(--color-text-secondary)]"
                            disabled={isSlotPending(entry.position)}
                          >
                            Cancel
                          </button>
                        ) : isOpen && canUndo ? (
                        <button
                          type="button"
                          onClick={() => leavePlayer(entry.player_id)}
                          className="shrink-0 text-xs font-semibold text-[var(--color-text-secondary)]"
                          disabled={isSlotPending(entry.position)}
                        >
                          Undo
                        </button>
                        ) : isOpen && canRequestRemoval ? (
                          <button
                            type="button"
                            onClick={() => requestRemoval(entry.player_id)}
                            className="shrink-0 text-xs font-semibold text-[var(--color-danger)]"
                            disabled={isSlotPending(entry.position)}
                          >
                            Remove me
                          </button>
                        ) : null}
                        {!entry.remove_requested ? (
                          <span
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-white"
                            aria-hidden="true"
                          >
                            {checkIcon("h-[13px] w-[13px]")}
                          </span>
                        ) : null}
                      </div>
                      {isPending && isOptimistic ? (
                        <span className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">
                          Claiming...
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openDropdown(slotPosition)}
                      className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-default"
                      onPointerEnter={onRosterIntent}
                      onTouchStart={onRosterIntent}
                    data-slot-trigger
                      aria-label="Add player"
                      disabled={freeSlotsReadOnly || isSlotPending(slotPosition)}
                    >
                      <span className="inline-flex min-w-0 items-center gap-3">
                        <span className="w-7 text-right text-base font-medium leading-none text-[var(--color-text-secondary)]">
                          {slotPosition}.
                        </span>
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[rgba(15,61,52,0.08)] text-[var(--color-text-secondary)]">
                          {userIcon("h-4 w-4")}
                        </span>
                        <span className="truncate text-[14px] font-medium leading-none text-[var(--color-text-secondary)]">
                          Free space
                        </span>
                      </span>
                      {freeSlotsReadOnly ? null : (
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[rgba(15,61,52,0.04)] text-[var(--color-text-secondary)]">
                          {plusIcon("h-[13px] w-[13px]")}
                        </span>
                      )}
                    </button>
                  )}

                  {slotError ? (
                    <p className="mt-2 text-[11px] font-semibold text-[var(--color-warning)]">
                      {slotError}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <Modal
        isOpen={openSlot !== null}
        title={openSlotTitle}
        onClose={() => setOpenSlot(null)}
        position="top"
      >
        <div className="flex h-full min-h-0 flex-col border-t border-[var(--color-border)] pt-4">
          <label className="sr-only" htmlFor="player-search">
            Search players
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--color-primary)]">
              {searchIcon("h-[18px] w-[18px]")}
            </span>
            <input
              id="player-search"
              type="search"
              value={playerSearch}
              onChange={(event) => setPlayerSearch(event.target.value)}
              className="ui-input pl-11 text-sm"
              placeholder="Search players..."
            />
          </div>

          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pb-24">
            {filteredAvailablePlayers.length > 0 ? (
              filteredAvailablePlayers.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  onClick={() => toggleSelectedToAdd(player.id)}
                  role="checkbox"
                  aria-checked={selectedToAdd.includes(player.id)}
                  className={`mb-2 flex w-full items-center gap-3 rounded-[8px] border border-[var(--color-border)] px-4 py-3 text-left text-sm text-[var(--color-text)] transition-colors ${
                    selectedToAdd.includes(player.id)
                      ? "bg-[rgba(31,122,99,0.12)]"
                      : "bg-[var(--off-white-green)] hover:bg-[var(--color-surface-highlight)]"
                  }`}
                  disabled={openSlot === null ? true : isSlotPending(openSlot)}
                >
                  <span className="min-w-0 flex flex-1 items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--color-text)]">
                      {formatPlayerName(player)}
                      <YouTag playerId={player.id} />
                    </span>
                    <span className="ml-auto inline-flex shrink-0 flex-col items-start text-left text-[11px] font-medium text-[var(--color-text-secondary)]">
                      <span className="font-normal text-[var(--color-text)]">
                        {formatLastSeenWeeksAgo(player.last_game_date)}
                      </span>
                    </span>
                  </span>
                  <SelectCheck checked={selectedToAdd.includes(player.id)} />
                </button>
              ))
            ) : availablePlayers.length > 0 ? (
              <div className="px-1 py-2 text-xs text-[var(--color-text-secondary)]">
                No players match your search
              </div>
            ) : !rosterLoaded ? (
              <div className="space-y-1 px-1 py-2">
                <div className="ui-skeleton h-8" />
                <div className="ui-skeleton h-8" />
                <div className="ui-skeleton h-8" />
              </div>
            ) : (
              <div className="px-1 py-2 text-xs text-[var(--color-text-secondary)]">
                No available players
              </div>
            )}
          </div>

          <div className="sticky bottom-0 mt-4 shrink-0 space-y-2 border-t border-[var(--color-border)] bg-white/95 pt-4 backdrop-blur">
            {selectedToAdd.length > 0 ? (
              <button
                type="button"
                onClick={() => void addSelectedPlayers()}
                className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-[rgba(15,61,52,0.1)] bg-[var(--color-primary-dark)] px-4 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(15,61,52,0.18)]"
                disabled={openSlot === null ? true : isSlotPending(openSlot)}
              >
                Add {selectedToAdd.length} player{selectedToAdd.length === 1 ? "" : "s"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleAddNew}
              className={
                selectedToAdd.length > 0
                  ? "ui-btn ui-btn-secondary flex w-full items-center justify-center gap-2"
                  : "flex w-full items-center justify-center gap-2 rounded-[8px] border border-[rgba(15,61,52,0.1)] bg-[var(--color-primary-dark)] px-4 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(15,61,52,0.18)]"
              }
              disabled={openSlot === null ? true : isSlotPending(openSlot)}
            >
              {plusIcon("h-[14px] w-[14px]")}
              Add new player
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(subMovePrompt)}
        title="Move sub up?"
        onClose={() => setSubMovePrompt(null)}
        position="center"
        closeVariant="icon"
      >
        {subMovePrompt ? (
          <>
            <p className="text-sm text-[var(--color-text-secondary)]">
              Fill the empty spot with Sub:{" "}
              <span className="font-semibold text-[var(--color-text)]">
                {formatPlayerName(subMovePrompt.suggestedSub.players)}
              </span>
              ?
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleMovePromptYes}
                className="ui-btn ui-btn-primary"
              >
                Yes, move up
              </button>
              <button
                type="button"
                onClick={handleMovePromptNo}
                className="ui-btn ui-btn-secondary"
              >
                No
              </button>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal isOpen={creating} title="Add new player" onClose={() => setCreating(false)}>
        <label className="ui-label">First name</label>
        <input
          type="text"
          value={newFirst}
          onChange={(event) => setNewFirst(event.target.value)}
          className="ui-input mt-2"
        />
        <label className="ui-label mt-3">Last name (optional)</label>
        <input
          type="text"
          value={newLast}
          onChange={(event) => setNewLast(event.target.value)}
          className="ui-input mt-2"
        />
        <button
          type="button"
          onClick={createPlayer}
          className="ui-btn ui-btn-primary mt-4 w-full"
        >
          Save player
        </button>
      </Modal>
    </div>
  );
}
