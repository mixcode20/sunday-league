"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { OPEN_PLAYER_DRAWER_EVENT } from "@/lib/leagueLinks";
import useSWR, { preload, useSWRConfig } from "swr";
import { fetcher } from "@/lib/swr";
import { archivePlayer } from "@/app/actions/players";
import Modal from "@/components/Modal";
// One import site shared by the lazy component and the preloader. A separate
// import() expression is a different site and warms a different chunk, which
// left the one dynamic() actually awaits still downloading after the tap.
import PlayerAvatar from "@/components/PlayerAvatar";
import PlayerDrawer from "@/components/PlayerDrawer";
import { useOrganiserMode } from "@/components/OrganiserModeProvider";
import type { LeagueSortDirection, LeagueStatRow, PlayerStats } from "@/lib/types";
import { formatShortGameDate } from "@/lib/utils";

// Warm the stats request as the pointer lands rather than on click, so the
// drawer usually opens against SWR's cache. Deduped through that cache.
//
// PlayerDrawer is imported statically rather than via next/dynamic: the lazy
// boundary cost ~260ms per expand on a throttled phone (425ms -> 163ms when
// removed) and only saved ~1.7KB over the wire, since its markup is mostly
// repeated class strings and compresses heavily.
const preloadPlayerStats = (playerId: string) => {
  void preload(`/api/players/${playerId}/stats`, fetcher);
};

type SortKey = "gp" | "w" | "l" | "winPct" | "goalDifference";

const columns: [SortKey, string][] = [
  ["gp", "GP"],
  ["w", "W"],
  ["l", "L"],
  ["winPct", "W%"],
  ["goalDifference", "GD"],
];

const compareByName = (a: LeagueStatRow, b: LeagueStatRow) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

const compareNumeric = (
  a: number,
  b: number,
  direction: LeagueSortDirection
) => (direction === "desc" ? b - a : a - b);

// "Last played Sun 29 Nov" over the stat columns of an open row. Reads the
// same cached stats request the drawer makes, so it costs nothing extra.
// The GP column is 11% of the table and the five stat columns 60%, so GP
// takes 11/60 of the pill to stay centred under its own header.
const GP_SHARE_OF_STATS = `${(11 / 60) * 100}%`;

function LastPlayedOverlay({ playerId, gp }: { playerId: string; gp: number }) {
  const { data } = useSWR<PlayerStats>(`/api/players/${playerId}/stats`, fetcher);
  return (
    <div className="flex min-h-8 items-center whitespace-nowrap rounded-full bg-[rgba(15,61,52,0.06)] text-[11px] text-[var(--color-text-secondary)] animate-[ui-fade-in_200ms_ease-out]">
      <span
        className="shrink-0 text-center text-xs text-[var(--color-text-secondary)]"
        style={{ width: GP_SHARE_OF_STATS }}
      >
        {gp}
      </span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-1 pr-2.5">
      {data ? (
        data.lastPlayedDate ? (
          <>
            Last played
            <span className="font-semibold text-[var(--color-text)]">
              {formatShortGameDate(data.lastPlayedDate)}
            </span>
          </>
        ) : (
          "No games yet"
        )
      ) : (
        <span className="h-3 w-28 animate-pulse rounded bg-[rgba(15,61,52,0.1)]" />
      )}
      </span>
    </div>
  );
}

export default function LeagueTableClient({ rows }: { rows: LeagueStatRow[] }) {
  const { isUnlocked, organiserPin } = useOrganiserMode();
  const { mutate } = useSWRConfig();
  const [sortKey, setSortKey] = useState<SortKey>("winPct");
  const [direction, setDirection] = useState<LeagueSortDirection>("desc");
  // /league?player=<id> (e.g. "See my stats" in the profile) opens that
  // player's drawer. Synced during render so a client-side navigation to a
  // new ?player= while already on /league opens the new one too.
  const linkedPlayerId = useSearchParams().get("player");
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(linkedPlayerId);
  const [syncedLinkedPlayerId, setSyncedLinkedPlayerId] = useState(linkedPlayerId);
  // Bumped on every request to open a drawer, so the scroll runs even when
  // the same player is asked for twice.
  // anchorTop: where the tapped row sat on screen at the moment of the tap.
  const [scrollRequest, setScrollRequest] = useState<{
    id: string;
    at: number;
    anchorTop?: number;
  } | null>(
    linkedPlayerId ? { id: linkedPlayerId, at: 0 } : null
  );

  if (syncedLinkedPlayerId !== linkedPlayerId) {
    setSyncedLinkedPlayerId(linkedPlayerId);
    if (linkedPlayerId) {
      setExpandedPlayerId(linkedPlayerId);
      setScrollRequest((prev) => ({ id: linkedPlayerId, at: (prev?.at ?? 0) + 1 }));
    }
  }

  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id !== "string") return;
      setExpandedPlayerId(id);
      setScrollRequest((prev) => ({ id, at: (prev?.at ?? 0) + 1 }));
    };
    window.addEventListener(OPEN_PLAYER_DRAWER_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PLAYER_DRAWER_EVENT, onOpen);
  }, []);

  // Opening a row closes whichever was open. If that one was above, everything
  // below it shifts up by the old drawer's height, flinging the tapped row off
  // the top of the screen before the glide drags it back down. Before the
  // browser paints, scroll by exactly that shift so the tapped row stays
  // under the finger; the glide then moves it up into place.
  useLayoutEffect(() => {
    if (scrollRequest?.anchorTop === undefined) return;
    const row = document.getElementById(`league-row-${scrollRequest.id}`);
    if (!row) return;
    const shift = row.getBoundingClientRect().top - scrollRequest.anchorTop;
    if (Math.abs(shift) > 1) window.scrollBy(0, shift);
  }, [scrollRequest]);

  // Scroll the requested row to just below the sticky nav and table header.
  //
  // Hand-rolled rather than scrollTo({ behavior: "smooth" }): the drawer's
  // stats stream in while it scrolls, and on arrival from another page the
  // router is still settling its own scroll. Native smooth scrolling aims at
  // where the row was when it started and gets cut short; this recomputes
  // the target every frame, so it eases onto where the row actually is.
  useEffect(() => {
    if (!scrollRequest) return;
    const SCROLL_MARGIN = 15;
    // Plus 5% of the screen height, so an opened row sits a little lower than
    // flush under the sticky header.
    const EXTRA_OFFSET_RATIO = 0.05;
    const DURATION_MS = 550;
    const START_DELAY_MS = 120;

    const targetTop = () => {
      const row = document.getElementById(`league-row-${scrollRequest.id}`);
      if (!row) return null;
      // Whatever is stuck to the top covers this much: the site nav (taller
      // when it wraps on small phones) or the table header, which sticks at
      // 69px. Measured, not hard-coded, for that reason.
      const nav = document.querySelector("[data-sticky-nav]");
      const thead = row.closest("table")?.querySelector("thead");
      const covered = Math.max(
        nav?.getBoundingClientRect().height ?? 0,
        69 + (thead?.getBoundingClientRect().height ?? 0)
      );
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const top =
        row.getBoundingClientRect().top +
        window.scrollY -
        covered -
        SCROLL_MARGIN -
        window.innerHeight * EXTRA_OFFSET_RATIO;
      return Math.max(0, Math.min(top, max));
    };

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let cancelled = false;
    // A tap or wheel during the animation hands control back to the user.
    const stop = () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
    const userEvents = ["wheel", "touchstart", "keydown"] as const;

    const timeout = window.setTimeout(() => {
      const startY = window.scrollY;
      const startedAt = performance.now();
      userEvents.forEach((name) => window.addEventListener(name, stop, { passive: true }));

      const step = (now: number) => {
        if (cancelled) return;
        const target = targetTop();
        if (target === null) return;
        if (reduceMotion) {
          window.scrollTo(0, target);
          return;
        }
        const t = Math.min((now - startedAt) / DURATION_MS, 1);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        window.scrollTo(0, startY + (target - startY) * eased);
        if (t < 1) frame = window.requestAnimationFrame(step);
      };
      frame = window.requestAnimationFrame(step);
    }, START_DELAY_MS);

    return () => {
      window.clearTimeout(timeout);
      stop();
      userEvents.forEach((name) => window.removeEventListener(name, stop));
    };
  }, [scrollRequest]);
  const [playerPendingArchive, setPlayerPendingArchive] = useState<LeagueStatRow | null>(null);
  const [archiveInput, setArchiveInput] = useState("");
  const [isArchiving, setIsArchiving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const goalDifferenceRankMap = useMemo(() => {
    const eligible = rows.filter((r) => r.gp > 3);
    const unique = [...new Set(eligible.map((r) => r.goalDifference))].sort((a, b) => b - a);
    const map = new Map<string, number>();
    for (const row of eligible) {
      map.set(row.id, unique.indexOf(row.goalDifference) + 1);
    }
    return map;
  }, [rows]);

  const avgGoalsRankMap = useMemo(() => {
    const eligible = rows.filter((r) => r.gp > 3 && r.gamesWithScore > 0);
    const unique = [...new Set(eligible.map((r) => r.goalsFor / r.gamesWithScore))].sort((a, b) => b - a);
    const map = new Map<string, number>();
    for (const row of eligible) {
      const rank = unique.indexOf(row.goalsFor / row.gamesWithScore) + 1;
      map.set(row.id, rank);
    }
    return map;
  }, [rows]);

  const worstAttackerSet = useMemo(() => {
    const eligible = rows.filter((r) => r.gp > 3 && r.gamesWithScore > 0);
    if (eligible.length === 0) return new Set<string>();
    const minAvg = Math.min(...eligible.map((r) => r.goalsFor / r.gamesWithScore));
    return new Set(eligible.filter((r) => r.goalsFor / r.gamesWithScore === minAvg).map((r) => r.id));
  }, [rows]);

  const avgConcededRankMap = useMemo(() => {
    const eligible = rows.filter((r) => r.gp > 3 && r.gamesWithScore > 0);
    const unique = [...new Set(eligible.map((r) => r.goalsAgainst / r.gamesWithScore))].sort((a, b) => a - b);
    const map = new Map<string, number>();
    for (const row of eligible) {
      const rank = unique.indexOf(row.goalsAgainst / row.gamesWithScore) + 1;
      map.set(row.id, rank);
    }
    return map;
  }, [rows]);

  const worstDefenderSet = useMemo(() => {
    const eligible = rows.filter((r) => r.gp > 3 && r.gamesWithScore > 0);
    if (eligible.length === 0) return new Set<string>();
    const maxAvg = Math.max(...eligible.map((r) => r.goalsAgainst / r.gamesWithScore));
    return new Set(eligible.filter((r) => r.goalsAgainst / r.gamesWithScore === maxAvg).map((r) => r.id));
  }, [rows]);

  const { sorted, div2Sorted } = useMemo(() => {
    const div1 = rows.filter((r) => r.gp >= 4);
    const div2 = rows.filter((r) => r.gp >= 1 && r.gp < 4);

    const sorter = (a: LeagueStatRow, b: LeagueStatRow) => {
      if (sortKey === "winPct") {
        const winPctDiff = compareNumeric(a.winPct, b.winPct, direction);
        if (winPctDiff !== 0) return winPctDiff;

        const goalDifferenceDiff = compareNumeric(a.goalDifference, b.goalDifference, direction);
        if (goalDifferenceDiff !== 0) return goalDifferenceDiff;

        // Fewest games played ranks higher (ascending regardless of direction)
        const gpDiff = a.gp - b.gp;
        if (gpDiff !== 0) return gpDiff;

        return compareByName(a, b);
      }

      const diff = compareNumeric(a[sortKey], b[sortKey], direction);
      if (diff !== 0) return diff;

      return compareByName(a, b);
    };

    return {
      sorted: [...div1].sort(sorter),
      div2Sorted: [...div2].sort(sorter),
    };
  }, [rows, sortKey, direction]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setDirection("desc");
  };

  const closeArchiveModal = () => {
    if (isArchiving) return;
    setPlayerPendingArchive(null);
    setArchiveInput("");
  };

  const refreshLeagueRelatedData = async () => {
    await Promise.all([
      mutate("/api/league/overview"),
      mutate("/api/game/overview"),
      mutate("/api/teams/overview"),
      mutate((key) => typeof key === "string" && key.startsWith("/api/results/overview")),
    ]);
  };

  const handleArchivePlayer = async () => {
    if (!playerPendingArchive || !organiserPin) return;
    if (archiveInput.trim() !== "ARCHIVE") {
      setMessage({ type: "error", text: 'Type "ARCHIVE" to confirm.' });
      return;
    }

    setIsArchiving(true);
    setMessage(null);

    const result = await archivePlayer(organiserPin, playerPendingArchive.id);

    if (!result.ok) {
      setMessage({
        type: "error",
        text: result.error,
      });
      setIsArchiving(false);
      return;
    }

    await refreshLeagueRelatedData();
    setMessage({
      type: "success",
      text: `${playerPendingArchive.name} was archived.`,
    });
    setIsArchiving(false);
    setPlayerPendingArchive(null);
    setArchiveInput("");
  };

  return (
    <div className="space-y-3">
      {message ? (
        <div
          className={`ui-banner ${
            message.type === "success"
              ? "ui-banner-success"
              : "ui-banner-danger"
          }`}
        >
          {message.text}
        </div>
      ) : null}
      <div className="ui-table-shell">
        <table className="w-full table-fixed text-left text-xs">
          <colgroup>
            <col style={{ width: "6%" }} />
            <col style={{ width: "34%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "13%" }} />
          </colgroup>
          <thead className="text-[11px] uppercase tracking-[0.14em] text-white">
            <tr>
              <th className="sticky top-[69px] z-10 rounded-tl-[8px] bg-[var(--color-primary-dark)] px-2 py-[0.85rem] text-center" />
              <th className="sticky top-[69px] z-10 bg-[var(--color-primary-dark)] px-3 py-[0.85rem]">
                Player
              </th>
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  className="relative sticky top-[69px] z-10 cursor-pointer bg-[var(--color-primary-dark)] px-2 py-[0.85rem] text-center align-middle last:rounded-tr-[8px]"
                  onClick={() => toggleSort(key)}
                >
                  <div className="flex items-center justify-center leading-tight">
                    <span>{label}</span>
                  </div>
                  {sortKey === key ? (
                    <span className="pointer-events-none absolute bottom-[0.2rem] left-1/2 -translate-x-1/2 text-[10px]">
                      {direction === "asc" ? "▲" : "▼"}
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.length > 0 ? (
              sorted.map((row, index) => {
                const isExpanded = expandedPlayerId === row.id;
                return (
                  <Fragment key={row.id}>
                    <tr
                      id={`league-row-${row.id}`}
                      className={`cursor-pointer border-t ${isExpanded ? "border-[rgba(15,61,52,0.25)] bg-[var(--color-surface-highlight)]" : "border-[rgba(229,231,235,0.9)] bg-[var(--off-white-green)] hover:bg-[var(--color-surface-highlight)]"}`}
                      onPointerEnter={() => preloadPlayerStats(row.id)}
                      onTouchStart={() => preloadPlayerStats(row.id)}
                      onClick={(event) => {
                        if (isExpanded) {
                          setExpandedPlayerId(null);
                          return;
                        }
                        // Same open-and-glide as "See my game stats".
                        const anchorTop = event.currentTarget.getBoundingClientRect().top;
                        setExpandedPlayerId(row.id);
                        setScrollRequest((prev) => ({
                          id: row.id,
                          at: (prev?.at ?? 0) + 1,
                          anchorTop,
                        }));
                      }}
                    >
                      <td className="px-2 py-2.5 align-middle text-center text-[10px] font-medium text-[var(--color-text-secondary)] opacity-50">
                        {index + 1}
                      </td>
                      <td className="py-2.5 pl-[5px] pr-3 align-middle font-medium text-[var(--color-text)]">
                        <div className={`relative flex min-h-8 items-center ${isUnlocked ? "pr-[4.25rem]" : "pr-5"}`}>
                          {isExpanded ? (
                            <PlayerAvatar
                              player={{
                                first_name: row.firstName ?? row.name,
                                last_name: row.lastName ?? "",
                                avatar_url: row.avatarUrl ?? null,
                              }}
                              className="mr-2 h-7 w-7 animate-[ui-fade-in_200ms_ease-out]"
                            />
                          ) : null}
                          <span className="min-w-0 truncate">{row.name}</span>
                          <span className={`absolute top-1/2 -translate-y-1/2 select-none text-sm font-bold text-[var(--color-text-secondary)] opacity-[0.65] ${isUnlocked ? "right-9" : "right-0"}`}>
                            {isExpanded ? "−" : "+"}
                          </span>
                          {isUnlocked ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMessage(null);
                                setArchiveInput("");
                                setPlayerPendingArchive(row);
                              }}
                              className="absolute right-0 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-danger)] bg-[var(--color-danger)] text-sm font-semibold leading-none text-white shadow-[0_6px_16px_rgba(229,72,77,0.22)]"
                              aria-label={`Archive ${row.name}`}
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                      </td>
                      {isExpanded ? (
                        // While open, the drawer below shows the figures in
                        // full, so the stat columns give way to one pill: GP,
                        // still under its own column, then when they last
                        // played.
                        <td colSpan={5} className="px-0 py-2.5 align-middle">
                          <LastPlayedOverlay playerId={row.id} gp={row.gp} />
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.gp}</td>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.w}</td>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.l}</td>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">
                            {row.winPct.toFixed(0)}%
                          </td>
                          <td className={`px-2 py-2.5 align-middle text-center font-medium ${row.goalDifference > 0 ? "text-[var(--color-success)]" : row.goalDifference < 0 ? "text-[var(--color-danger)]" : "text-[var(--color-text-secondary)]"}`}>
                            {row.goalDifference}
                          </td>
                        </>
                      )}
                    </tr>
                    {isExpanded && (
                      <tr className="bg-[var(--color-surface-highlight)]">
                        <td
                          colSpan={7}
                          className="border-b border-[rgba(15,61,52,0.25)] px-3 pb-3 pt-0"
                        >
                          <div className="mx-auto h-px w-[93%] bg-[var(--color-border)]" />
                          <div className="pt-3">
                            <PlayerDrawer
                              playerId={row.id}
                              row={row}
                              avgGoalsRank={avgGoalsRankMap.get(row.id)}
                              isWorstAttacker={worstAttackerSet.has(row.id)}
                              avgConcededRank={avgConcededRankMap.get(row.id)}
                              isWorstDefender={worstDefenderSet.has(row.id)}
                              totalGdRank={goalDifferenceRankMap.get(row.id)}
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            ) : (
              <tr className="bg-[var(--off-white-green)]">
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--color-text-secondary)]">
                  No locked results yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {div2Sorted.length > 0 ? (
        <div className="space-y-2 pt-2">
          <div className="px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
              Division 2 <span className="font-normal opacity-70">· fewer than 4 games</span>
            </h2>
          </div>
          <div className="ui-table-shell opacity-80">
            <table className="w-full table-fixed text-left text-xs">
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "34%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "13%" }} />
              </colgroup>
              <thead className="text-[11px] uppercase tracking-[0.14em] text-white">
                <tr>
                  <th className="rounded-tl-[8px] bg-[var(--color-primary-dark)] px-2 py-[0.85rem] text-center" />
                  <th className="bg-[var(--color-primary-dark)] px-3 py-[0.85rem]">
                    Player
                  </th>
                  {columns.map(([key, label]) => (
                    <th
                      key={key}
                      className="bg-[var(--color-primary-dark)] px-2 py-[0.85rem] text-center align-middle last:rounded-tr-[8px]"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {div2Sorted.map((row, index) => (
                  <tr
                    key={row.id}
                    id={`league-row-${row.id}`}
                    className={`border-t border-[rgba(229,231,235,0.9)] ${
                      linkedPlayerId === row.id
                        ? "bg-[var(--color-surface-highlight)] ring-2 ring-inset ring-[var(--color-primary)]"
                        : "bg-[var(--off-white-green)]"
                    }`}
                  >
                    <td className="px-2 py-2.5 align-middle text-center text-[10px] font-medium text-[var(--color-text-secondary)] opacity-50">
                      {index + 1}
                    </td>
                    <td className="py-2.5 pl-0 pr-3 align-middle font-medium text-[var(--color-text)]">
                      <div className={`relative flex min-h-8 items-center ${isUnlocked ? "pr-9" : ""}`}>
                        <span>{row.name}</span>
                        {isUnlocked ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMessage(null);
                              setArchiveInput("");
                              setPlayerPendingArchive(row);
                            }}
                            className="absolute right-0 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--color-danger)] bg-[var(--color-danger)] text-sm font-semibold leading-none text-white shadow-[0_6px_16px_rgba(229,72,77,0.22)]"
                            aria-label={`Archive ${row.name}`}
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.gp}</td>
                    <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.w}</td>
                    <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.l}</td>
                    <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">
                      {row.winPct.toFixed(0)}%
                    </td>
                    <td className={`px-2 py-2.5 align-middle text-center font-medium ${row.goalDifference > 0 ? "text-[var(--color-success)]" : row.goalDifference < 0 ? "text-[var(--color-danger)]" : "text-[var(--color-text-secondary)]"}`}>
                      {row.goalDifference}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <Modal
        isOpen={Boolean(playerPendingArchive)}
        title="Archive player"
        onClose={closeArchiveModal}
        position="top"
      >
        <div className="space-y-4 text-sm text-[var(--color-text-secondary)]">
          <p>
            This will archive{" "}
            <span className="font-semibold text-[var(--color-text)]">
              {playerPendingArchive?.name}
            </span>{" "}
            and remove them from future selection.
          </p>
          <p>
            They will no longer appear in active dropdowns and player lists, but historical
            gameweek entries, results, and league data will be preserved.
          </p>
          <div className="ui-banner ui-banner-warning">
            Type <span className="font-semibold text-[var(--color-text)]">ARCHIVE</span> to confirm.
          </div>
          <input
            type="text"
            value={archiveInput}
            onChange={(event) => setArchiveInput(event.target.value)}
            className="ui-input"
            placeholder="ARCHIVE"
            autoCapitalize="characters"
          />
          {message?.type === "error" ? (
            <p className="ui-banner ui-banner-danger">
              {message.text}
            </p>
          ) : null}
          <button
            type="button"
            onClick={handleArchivePlayer}
            disabled={isArchiving}
            className="ui-btn ui-btn-danger w-full"
          >
            {isArchiving ? "Archiving..." : "Archive player"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
