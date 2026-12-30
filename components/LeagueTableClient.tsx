"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import SelectCheck from "@/components/SelectCheck";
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

type SortKey = "gp" | "w" | "l" | "winPct" | "goalDifference" | "attendancePct";

const columns: [SortKey, string][] = [
  ["gp", "GP"],
  ["w", "W"],
  ["l", "L"],
  ["winPct", "W%"],
  ["goalDifference", "GD"],
  ["attendancePct", "Att"],
];

type StatusFilter = "active" | "all";
type AttendanceWindow = "all" | "last8";
const ATTENDANCE_STORAGE_KEY = "league-attendance-window";

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-full bg-[rgba(15,61,52,0.06)] p-0.5 text-[11px] font-semibold"
    >
      {options.map(([optionValue, optionLabel]) => (
        <button
          key={optionValue}
          type="button"
          role="radio"
          aria-checked={value === optionValue}
          onClick={() => onChange(optionValue)}
          className={`whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors ${
            value === optionValue
              ? "bg-[var(--color-primary)] text-white shadow-sm"
              : "text-[var(--color-text-secondary)]"
          }`}
        >
          {optionLabel}
        </button>
      ))}
    </div>
  );
}

// Rank, Player, GP, W, L, W%, GD, Att, toggle.
const COLUMN_WIDTHS = ["6%", "26%", "9%", "9%", "9%", "11%", "10%", "12%", "8%"];
const TOTAL_COLUMNS = COLUMN_WIDTHS.length;

// Division 1 needs this many games; Division 2 is 1 to DIV1_MIN_GAMES - 1.
const DIV1_MIN_GAMES = 7;
// In the Last 8 view nobody can pass 8, so Division 1 is 4 of the last 8.
const DIV1_MIN_GAMES_LAST8 = 4;

function TableColgroup() {
  return (
    <colgroup>
      {COLUMN_WIDTHS.map((width, index) => (
        <col key={index} style={{ width }} />
      ))}
    </colgroup>
  );
}

const weeksSince = (date: string | null) => {
  if (!date) return "inactive";
  const weeks = Math.floor((Date.now() - new Date(date).getTime()) / (7 * 24 * 60 * 60 * 1000));
  return `${Math.max(weeks, 1)}w`;
};

function InactiveTag({ row }: { row: LeagueStatRow }) {
  if (row.status !== "inactive") return null;
  return (
    <span className="ml-1.5 shrink-0 rounded-full bg-[rgba(15,61,52,0.08)] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-[var(--color-text-secondary)]">
      {weeksSince(row.lastPlayedDate)}
    </span>
  );
}

const compareByName = (a: LeagueStatRow, b: LeagueStatRow) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

const compareNumeric = (
  a: number,
  b: number,
  direction: LeagueSortDirection
) => (direction === "desc" ? b - a : a - b);

function PlusIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

// "Last played Sun 29 Nov" over the stat columns of an open row. Reads the
// same cached stats request the drawer makes, so it costs nothing extra.
// Open and close both take this long; the close keeps the drawer mounted
// until it finishes.
const DRAWER_ANIMATION_MS = 260;

// "Last played Sun 29 Nov" over W / L / W% / GD and the toggle column of an
// open row, ending in the row's close "x". Reads the same cached stats
// request the drawer makes, so it costs nothing extra.
function LastPlayedOverlay({ playerId }: { playerId: string }) {
  const { data } = useSWR<PlayerStats>(`/api/players/${playerId}/stats`, fetcher);
  return (
    <div className="mr-1 flex min-h-8 items-center whitespace-nowrap rounded-full bg-[rgba(15,61,52,0.06)] py-1 pl-2.5 pr-1 text-[11px] text-[var(--color-text-secondary)] animate-[ui-fade-in_200ms_ease-out]">
      <span className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden">
        {data ? (
          data.lastPlayedDate ? (
            <>
              {/* "Last played" where it fits; just "Played" on narrow phones. */}
              <span className="hidden min-[380px]:inline">Last played</span>
              <span className="min-[380px]:hidden">Played</span>
              <span className="font-semibold text-[var(--color-text)]">
                {formatShortGameDate(data.lastPlayedDate)}
              </span>
            </>
          ) : (
            "No games yet"
          )
        ) : (
          <span className="h-3 w-24 animate-pulse rounded bg-[rgba(15,61,52,0.1)]" />
        )}
      </span>
      {/* The row's "+" turned into "x"; the whole row is the button. */}
      <span
        className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[rgba(15,61,52,0.08)] text-[var(--color-text)]"
        aria-hidden="true"
      >
        <PlusIcon className="h-3.5 w-3.5 rotate-45 animate-[ui-plus-to-x_200ms_ease-out]" />
      </span>
    </div>
  );
}

function InactiveDivider() {
  return (
    <tr className="bg-[rgba(15,61,52,0.04)]">
      <td
        colSpan={TOTAL_COLUMNS}
        className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]"
      >
        Inactive · not played in last 15 gameweeks
      </td>
    </tr>
  );
}

// How much of the top of the screen is covered by sticky things: the site nav
// (taller when it wraps on small phones) or the table header, which sticks at
// 69px. Measured, not hard-coded, for that reason.
const coveredTop = (fromEl: Element | null) => {
  const nav = document.querySelector("[data-sticky-nav]");
  const thead = fromEl?.closest("table")?.querySelector("thead");
  return Math.max(
    nav?.getBoundingClientRect().height ?? 0,
    69 +
      (document.querySelector("[data-league-filter]")?.getBoundingClientRect().height ?? 0) +
      (thead?.getBoundingClientRect().height ?? 0)
  );
};

// While you scroll down an open player's stats, their row has gone off the
// top. This pins a compact copy just under the table header so you still know
// whose stats they are, with the "x" to close. It lives inside the drawer's
// cell, so it unpins when their stats end and never follows you down the
// rest of the table.
function PinnedPlayerBar({ row, onClose }: { row: LeagueStatRow; onClose: () => void }) {
  const [pinned, setPinned] = useState(false);
  const stickyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const rowEl = document.getElementById(`league-row-${row.id}`);
    if (!rowEl) return;
    const top = coveredTop(rowEl);
    if (stickyRef.current) stickyRef.current.style.top = `${top}px`;
    // "Pinned" once the real row has slid up under the sticky header.
    const observer = new IntersectionObserver(
      ([entry]) => setPinned(!entry.isIntersecting && entry.boundingClientRect.top < top),
      { rootMargin: `-${Math.round(top)}px 0px 0px 0px` }
    );
    observer.observe(rowEl);
    return () => observer.disconnect();
  }, [row.id]);

  return (
    <div ref={stickyRef} className="sticky z-[5] h-0" style={{ top: 157 }}>
      <button
        type="button"
        onClick={onClose}
        tabIndex={pinned ? 0 : -1}
        aria-hidden={!pinned}
        aria-label={`Close ${row.name}`}
        className={`absolute inset-x-0 top-0 flex items-center gap-2 border-b border-[rgba(15,61,52,0.15)] bg-[var(--color-surface-highlight)] py-2 pl-3 text-left shadow-[0_6px_14px_rgba(15,61,52,0.08)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
          pinned ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0"
        }`}
      >
        <PlayerAvatar
          player={{
            first_name: row.firstName ?? row.name,
            last_name: row.lastName ?? "",
            avatar_url: row.avatarUrl ?? null,
          }}
          className="h-7 w-7"
        />
        <span className="min-w-0 max-w-[35%] truncate text-xs font-medium text-[var(--color-text)]">
          {row.name}
        </span>
        <span className="min-w-0 flex-1">
          <LastPlayedOverlay playerId={row.id} />
        </span>
      </button>
    </div>
  );
}

export default function LeagueTableClient({ rows: allRows }: { rows: LeagueStatRow[] }) {
  const { isUnlocked, organiserPin } = useOrganiserMode();
  const { mutate } = useSWRConfig();
  const [sortKey, setSortKey] = useState<SortKey>("winPct");
  const [direction, setDirection] = useState<LeagueSortDirection>("desc");
  const [statusFilter, setStatusFilterState] = useState<StatusFilter>("active");
  const [showInactive, setShowInactive] = useState(false);
  const [attendanceWindow, setAttendanceWindowState] = useState<AttendanceWindow>("all");
  useEffect(() => {
    try {
      const savedWindow = window.localStorage.getItem(ATTENDANCE_STORAGE_KEY);
      // Read after hydration so the server and first client render agree.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (savedWindow === "all" || savedWindow === "last8") setAttendanceWindowState(savedWindow);
    } catch {}
  }, []);
  const setAttendanceWindow = (value: AttendanceWindow) => {
    setAttendanceWindowState(value);
    // Choosing a window means you want to compare attendance: sort by it.
    setSortKey("attendancePct");
    setDirection("desc");
    try {
      window.localStorage.setItem(ATTENDANCE_STORAGE_KEY, value);
    } catch {}
  };
  const allRowsById = useMemo(() => new Map(allRows.map((row) => [row.id, row])), [allRows]);
  // Last 8 swaps every table figure for its last-8 version, so sorting,
  // the tiebreaks and the columns all read the same fields either way.
  // Players with no game in the window drop out.
  const rows = useMemo(
    () =>
      attendanceWindow === "last8"
        ? allRows
            .filter((row) => row.last8.gp > 0)
            .map((row) => ({ ...row, ...row.last8, attendancePct: row.attendanceLast8Pct }))
        : allRows,
    [allRows, attendanceWindow]
  );
  const div1MinGames = attendanceWindow === "last8" ? DIV1_MIN_GAMES_LAST8 : DIV1_MIN_GAMES;
  // Not remembered: every visit starts on Active.
  const setStatusFilter = setStatusFilterState;
  // /league?player=<id> (e.g. "See my stats" in the profile) opens that
  // player's drawer. Synced during render so a client-side navigation to a
  // new ?player= while already on /league opens the new one too.
  const linkedPlayerId = useSearchParams().get("player");
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(linkedPlayerId);
  const [syncedLinkedPlayerId, setSyncedLinkedPlayerId] = useState(linkedPlayerId);
  // The drawer that is animating shut. It stays mounted for the length of
  // the close animation, then unmounts.
  const [closingPlayerId, setClosingPlayerId] = useState<string | null>(null);
  const startClosing = (id: string | null) => {
    if (!id) return;
    setClosingPlayerId(id);
    window.setTimeout(
      () => setClosingPlayerId((current) => (current === id ? null : current)),
      DRAWER_ANIMATION_MS
    );
  };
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
      const covered = coveredTop(row);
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

  // Drawer ranks compare against the players on show: with Active ticked,
  // inactive players neither take a rank nor push others down.
  const rankPool = useMemo(
    () => (statusFilter === "active" ? allRows.filter((r) => r.status === "active") : allRows),
    [allRows, statusFilter]
  );

  const goalDifferenceRankMap = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES);
    const unique = [...new Set(eligible.map((r) => r.goalDifference))].sort((a, b) => b - a);
    const map = new Map<string, number>();
    for (const row of eligible) {
      map.set(row.id, unique.indexOf(row.goalDifference) + 1);
    }
    return map;
  }, [rankPool]);

  // Points per game, ranked like the others: Division 1 players, ties
  // share a rank. Rounded to the 2dp shown so equal-looking PPGs tie.
  const ppgRankMap = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES);
    const key = (r: LeagueStatRow) => Math.round(r.ppg * 100);
    const unique = [...new Set(eligible.map(key))].sort((a, b) => b - a);
    const map = new Map<string, number>();
    for (const row of eligible) map.set(row.id, unique.indexOf(key(row)) + 1);
    return map;
  }, [rankPool]);

  const avgGoalsRankMap = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES && r.gamesWithScore > 0);
    const unique = [...new Set(eligible.map((r) => r.goalsFor / r.gamesWithScore))].sort((a, b) => b - a);
    const map = new Map<string, number>();
    for (const row of eligible) {
      const rank = unique.indexOf(row.goalsFor / row.gamesWithScore) + 1;
      map.set(row.id, rank);
    }
    return map;
  }, [rankPool]);

  const worstAttackerSet = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES && r.gamesWithScore > 0);
    if (eligible.length === 0) return new Set<string>();
    const minAvg = Math.min(...eligible.map((r) => r.goalsFor / r.gamesWithScore));
    return new Set(eligible.filter((r) => r.goalsFor / r.gamesWithScore === minAvg).map((r) => r.id));
  }, [rankPool]);

  const avgConcededRankMap = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES && r.gamesWithScore > 0);
    const unique = [...new Set(eligible.map((r) => r.goalsAgainst / r.gamesWithScore))].sort((a, b) => a - b);
    const map = new Map<string, number>();
    for (const row of eligible) {
      const rank = unique.indexOf(row.goalsAgainst / row.gamesWithScore) + 1;
      map.set(row.id, rank);
    }
    return map;
  }, [rankPool]);

  const worstDefenderSet = useMemo(() => {
    const eligible = rankPool.filter((r) => r.gp >= DIV1_MIN_GAMES && r.gamesWithScore > 0);
    if (eligible.length === 0) return new Set<string>();
    const maxAvg = Math.max(...eligible.map((r) => r.goalsAgainst / r.gamesWithScore));
    return new Set(eligible.filter((r) => r.goalsAgainst / r.gamesWithScore === maxAvg).map((r) => r.id));
  }, [rankPool]);

  const { sorted, inactiveSorted, div2Sorted } = useMemo(() => {
    const div1 = rows.filter((r) => r.gp >= div1MinGames);
    const div2 = rows.filter((r) => r.gp >= 1 && r.gp < div1MinGames);
    const activeOnly = statusFilter === "active";
    const div1Main = activeOnly ? div1.filter((r) => r.status === "active") : div1;
    const div1Inactive = activeOnly ? div1.filter((r) => r.status === "inactive") : [];

    const sorter = (a: LeagueStatRow, b: LeagueStatRow) => {
      if (sortKey === "winPct") {
        const winPctDiff = compareNumeric(a.winPct, b.winPct, direction);
        if (winPctDiff !== 0) return winPctDiff;

        const goalDifferenceDiff = compareNumeric(a.goalDifference, b.goalDifference, direction);
        if (goalDifferenceDiff !== 0) return goalDifferenceDiff;

        // Then the more regular attender ranks higher.
        const attendanceDiff = b.attendancePct - a.attendancePct;
        if (attendanceDiff !== 0) return attendanceDiff;

        return compareByName(a, b);
      }

      const diff = compareNumeric(a[sortKey], b[sortKey], direction);
      if (diff !== 0) return diff;

      // Equal attendance: more games played ranks higher.
      if (sortKey === "attendancePct") {
        const gpDiff = compareNumeric(a.gp, b.gp, direction);
        if (gpDiff !== 0) return gpDiff;
      }

      return compareByName(a, b);
    };

    return {
      sorted: [...div1Main].sort(sorter),
      inactiveSorted: [...div1Inactive].sort(sorter),
      div2Sorted: [...div2].sort(sorter),
    };
  }, [rows, sortKey, direction, statusFilter, div1MinGames]);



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
      {/* Sticks under the nav; the table header sticks under it. */}
      <div
        data-league-filter
        className="sticky top-[69px] z-20 -mx-1 flex h-11 items-center justify-between gap-3 bg-[var(--color-background)] px-2"
      >
        <span className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-secondary)]">
          Player view
        </span>
        <div className="flex items-center gap-2">
          {/* Same pill as the attendance switch, with one option that toggles. */}
          <div className="inline-flex rounded-full bg-[rgba(15,61,52,0.06)] p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              role="checkbox"
              aria-checked={statusFilter === "active"}
              onClick={() => setStatusFilter(statusFilter === "active" ? "all" : "active")}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-1 pl-2 pr-3 text-[var(--color-text)]"
            >
              <SelectCheck checked={statusFilter === "active"} className="h-4 w-4" />
              Active
            </button>
          </div>
          <Segmented
            label="Stats window"
            value={attendanceWindow}
            onChange={setAttendanceWindow}
            options={[
              ["all", "All time"],
              ["last8", "Last 8"],
            ]}
          />
        </div>
      </div>
      <div className="ui-table-shell">
        <table className="w-full table-fixed text-left text-xs">
          <TableColgroup />
          <thead className="text-[11px] uppercase tracking-[0.14em] text-white">
            <tr>
              <th className="sticky top-[113px] z-10 rounded-tl-[8px] bg-[var(--color-primary)] px-2 py-[0.85rem] text-center" />
              <th className="sticky top-[113px] z-10 bg-[var(--color-primary)] px-3 py-[0.85rem]">
                Player
              </th>
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  className="relative sticky top-[113px] z-10 cursor-pointer bg-[var(--color-primary)] px-2 py-[0.85rem] text-center align-middle"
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
              <th
                className="sticky top-[113px] z-10 rounded-tr-[8px] bg-[var(--color-primary)]"
                aria-hidden="true"
              />
            </tr>
          </thead>
          <tbody>
            {sorted.length > 0 || inactiveSorted.length > 0 ? (
              [...sorted, ...(showInactive ? inactiveSorted : [])].map((row, index) => {
                const isExpanded = expandedPlayerId === row.id;
                const isInactiveSection = index >= sorted.length;
                return (
                  <Fragment key={row.id}>
                    {index === sorted.length ? <InactiveDivider /> : null}
                    <tr
                      id={`league-row-${row.id}`}
                      className={`cursor-pointer border-t ${isExpanded ? "border-[rgba(15,61,52,0.25)] bg-[var(--color-surface-highlight)]" : "border-[rgba(229,231,235,0.9)] bg-[var(--off-white-green)] hover:bg-[var(--color-surface-highlight)]"} ${isInactiveSection && !isExpanded ? "opacity-60" : ""}`}
                      onPointerEnter={() => preloadPlayerStats(row.id)}
                      onTouchStart={() => preloadPlayerStats(row.id)}
                      onClick={(event) => {
                        if (isExpanded) {
                          startClosing(row.id);
                          setExpandedPlayerId(null);
                          return;
                        }
                        // Switching rows: the previous drawer closes at once
                        // (not animated), so the anchoring below can hold the
                        // tapped row still; a drawer shrinking above it would
                        // fight the scroll.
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
                        {isInactiveSection ? "–" : index + 1}
                      </td>
                      <td className="py-2.5 pl-[5px] pr-3 align-middle font-medium text-[var(--color-text)]">
                        <div className={`relative flex min-h-8 items-center ${isUnlocked ? "pr-9" : ""}`}>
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
                          {isExpanded ? null : <InactiveTag row={row} />}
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
                      {isExpanded ? (
                        // While open, the drawer below shows the figures in
                        // full, so W / L / W% / GD and the toggle give way to
                        // one pill: when they last played, ending in the "x".
                        <td colSpan={TOTAL_COLUMNS - 3} className="px-0 py-2.5 align-middle">
                          <LastPlayedOverlay playerId={row.id} />
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.w}</td>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">{row.l}</td>
                          <td className="px-2 py-2.5 align-middle text-center text-[var(--color-text-secondary)]">
                            {row.winPct.toFixed(0)}%
                          </td>
                          <td className={`px-2 py-2.5 align-middle text-center font-medium ${row.goalDifference > 0 ? "text-[var(--color-success)]" : row.goalDifference < 0 ? "text-[var(--color-danger)]" : "text-[var(--color-text-secondary)]"}`}>
                            {row.goalDifference}
                          </td>
                          <td className={`px-1 py-2.5 align-middle text-center text-[var(--color-text-secondary)]`}>
                            {row.attendancePct.toFixed(0)}%
                          </td>
                          {/* Open / close toggle; the whole row is the button. */}
                          <td className="px-0 py-2.5 align-middle text-center">
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center text-[var(--color-text-secondary)] opacity-70"
                              aria-hidden="true"
                            >
                              {/* Just closed: the "x" spins back into the "+". */}
                              <PlusIcon
                                className={`h-3.5 w-3.5 ${
                                  closingPlayerId === row.id
                                    ? "animate-[ui-x-to-plus_220ms_ease-out]"
                                    : ""
                                }`}
                              />
                            </span>
                          </td>
                        </>
                      )}
                    </tr>
                    {isExpanded || closingPlayerId === row.id ? (
                      <tr className="bg-[var(--color-surface-highlight)]">
                        <td colSpan={TOTAL_COLUMNS} className="border-b border-[rgba(15,61,52,0.25)] p-0">
                          {isExpanded ? (
                            <PinnedPlayerBar
                              row={row}
                              onClose={() => {
                                // Closing from deep in the stats: bring the row
                                // back under the header first, so the page
                                // doesn't leave you somewhere else.
                                const rowEl = document.getElementById(`league-row-${row.id}`);
                                if (rowEl) {
                                  window.scrollTo(
                                    0,
                                    rowEl.getBoundingClientRect().top + window.scrollY - coveredTop(rowEl)
                                  );
                                }
                                startClosing(row.id);
                                setExpandedPlayerId(null);
                              }}
                            />
                          ) : null}
                          {/* Height animates via grid rows 0fr <-> 1fr, which
                              (unlike height: auto) can ease smoothly. */}
                          <div
                            className={`grid transition-[grid-template-rows,opacity] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
                              isExpanded
                                ? "grid-rows-[1fr] opacity-100 animate-[ui-drawer-open_280ms_cubic-bezier(0.2,0.8,0.2,1)]"
                                : "grid-rows-[0fr] opacity-0"
                            }`}
                            style={{ transitionDuration: `${DRAWER_ANIMATION_MS}ms` }}
                          >
                            <div className="min-h-0 overflow-hidden">
                              <div className="px-3 pb-3">
                                <div className="mx-auto h-px w-[93%] bg-[var(--color-border)]" />
                                <div className="pt-3">
                                  <PlayerDrawer
                                    playerId={row.id}
                                    row={allRowsById.get(row.id) ?? row}
                                    ppgRank={ppgRankMap.get(row.id)}
                                    avgGoalsRank={avgGoalsRankMap.get(row.id)}
                                    isWorstAttacker={worstAttackerSet.has(row.id)}
                                    avgConcededRank={avgConcededRankMap.get(row.id)}
                                    isWorstDefender={worstDefenderSet.has(row.id)}
                                    totalGdRank={goalDifferenceRankMap.get(row.id)}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            ) : (
              <tr className="bg-[var(--off-white-green)]">
                <td colSpan={TOTAL_COLUMNS} className="px-4 py-6 text-center text-[var(--color-text-secondary)]">
                  No locked results yet.
                </td>
              </tr>
            )}
            {inactiveSorted.length > 0 ? (
              <tr className="border-t border-[rgba(229,231,235,0.9)] bg-[var(--off-white-green)]">
                <td colSpan={TOTAL_COLUMNS} className="p-0">
                  <button
                    type="button"
                    onClick={() => setShowInactive((prev) => !prev)}
                    className="flex w-full items-center justify-center gap-1.5 py-2.5 text-[11px] font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-text)]"
                  >
                    {showInactive ? "Hide" : "Show"} {inactiveSorted.length} inactive{" "}
                    {inactiveSorted.length === 1 ? "player" : "players"}
                    <PlusIcon
                      className={`h-3 w-3 transition-transform ${showInactive ? "rotate-45" : ""}`}
                    />
                  </button>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {div2Sorted.length > 0 ? (
        <div className="space-y-2 pt-2">
          <div className="px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
              Division 2{" "}
              <span className="font-normal opacity-70">· fewer than {div1MinGames} games
                {attendanceWindow === "last8" ? " in last 8" : ""}</span>
            </h2>
          </div>
          <div className="ui-table-shell opacity-80">
            <table className="w-full table-fixed text-left text-xs">
              <TableColgroup />
              <thead className="text-[11px] uppercase tracking-[0.14em] text-white">
                <tr>
                  <th className="rounded-tl-[8px] bg-[var(--color-primary)] px-2 py-[0.85rem] text-center" />
                  <th className="bg-[var(--color-primary)] px-3 py-[0.85rem]">
                    Player
                  </th>
                  {columns.map(([key, label]) => (
                    <th
                      key={key}
                      className="bg-[var(--color-primary)] px-2 py-[0.85rem] text-center align-middle"
                    >
                      {label}
                    </th>
                  ))}
                  <th className="rounded-tr-[8px] bg-[var(--color-primary)]" aria-hidden="true" />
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
                        <span className="min-w-0 truncate">{row.name}</span>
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
                    <td className={`px-1 py-2.5 align-middle text-center text-[var(--color-text-secondary)]`}>
                      {row.attendancePct.toFixed(0)}%
                    </td>
                    <td aria-hidden="true" />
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
