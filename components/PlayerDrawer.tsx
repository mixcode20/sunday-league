"use client";

import { useLayoutEffect, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/swr";
import Modal from "@/components/Modal";
import TeamsReadOnly from "@/components/TeamsReadOnly";
import { formatGameweekDate, getGameweekWinner } from "@/lib/utils";
import type {
  Gameweek,
  GameweekPlayer,
  LeagueStatRow,
  PlayerFormEntry,
  PlayerStats,
} from "@/lib/types";

const FORM_W = 5 * 25 + 4 * 4; // 141px — exactly 5 tiles

const RESULT_BG: Record<"w" | "l" | "d", string> = {
  w: "var(--color-success)",
  l: "var(--color-danger)",
  d: "var(--color-draw)",
};

const TEAM_STRIPE: Record<"darks" | "whites", string> = {
  darks: "var(--color-primary-dark)",
  whites: "#ffffff",
};

// A draw is badged once, centred under the score, rather than on either side.
const DRAW_PIN =
  "absolute bottom-0 left-1/2 -translate-x-1/2 inline-flex items-center rounded-full border border-[rgba(15,61,52,0.18)] bg-white px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-[var(--color-primary-dark)] shadow-[0_8px_18px_rgba(15,61,52,0.08)]";

const winnerPin = (winner: Gameweek["winner"], team: "darks" | "whites") => {
  if (winner !== team) {
    return "absolute bottom-0 left-0 inline-flex items-center rounded-full border border-transparent bg-transparent px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-transparent shadow-none";
  }
  if (team === "darks") {
    return "absolute bottom-0 left-0 inline-flex items-center rounded-full border border-[rgba(15,61,52,0.18)] bg-[var(--color-primary-dark)] px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-white shadow-[0_8px_18px_rgba(15,61,52,0.14)]";
  }
  return "absolute bottom-0 left-0 inline-flex items-center rounded-full border border-[rgba(31,122,99,0.18)] bg-white px-3 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-[var(--color-primary-dark)] shadow-[0_8px_18px_rgba(15,61,52,0.08)]";
};

function FormTile({
  result,
  team,
  onClick,
}: {
  result: "w" | "l" | "d";
  team: "darks" | "whites";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full flex-col overflow-hidden rounded-[3px] active:opacity-70"
      style={{ height: 38, border: "1px solid var(--color-text-secondary)" }}
    >
      <div
        className="flex items-center justify-center text-[11px] font-bold leading-none text-white"
        style={{ flex: 3, background: RESULT_BG[result] }}
      >
        {result.toUpperCase()}
      </div>
      <div style={{ flex: 1, background: TEAM_STRIPE[team] }} />
    </button>
  );
}

// Which side they're usually picked for, as a mini split in the record row.
// Mini stacked bar: Darks | Whites share of team picks, % inside each colour.
function TeamPicksMini({ darks, whites }: { darks: number; whites: number }) {
  const darkPct = Math.round((darks / (darks + whites)) * 100);
  const segments = [
    { key: "Darks", pct: darkPct, className: "bg-[var(--color-primary-dark)] text-white" },
    { key: "Whites", pct: 100 - darkPct, className: "bg-white text-[var(--color-text)]" },
  ];
  return (
    <span
      className="flex h-[18px] w-[132px] overflow-hidden rounded-[4px] border border-[rgba(15,61,52,0.2)] text-[9px] font-bold tabular-nums"
      title={`Picked for Darks ${darks} times, Whites ${whites} times`}
    >
      {segments.map((segment) =>
        segment.pct === 0 ? null : (
          <span
            key={segment.key}
            className={`flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap ${segment.className}`}
            style={{ width: `${segment.pct}%` }}
          >
            {/* Full name when there's room, % only when tight, nothing when tiny. */}
            {segment.pct >= 50 ? (
              `${segment.key === "Darks" ? "Dark" : "White"} ${segment.pct}%`
            ) : segment.pct >= 20 ? (
              <>
                <span className="sr-only">{segment.key} </span>
                {segment.pct}%
              </>
            ) : (
              <span className="sr-only">{`${segment.key} ${segment.pct}%`}</span>
            )}
          </span>
        )
      )}
    </span>
  );
}

function PpgSparkline({ data }: { data: number[] }) {
  if (data.length < 2) {
    return (
      <div className="flex h-full items-end pb-1">
        {data.length === 1 && (
          <p className="text-right text-[10px] text-[var(--color-text-secondary)]">
            now · {data[0].toFixed(2)} PPG
          </p>
        )}
      </div>
    );
  }

  const W = 200;
  const H = 44;
  const PAD_X = 2;
  const PAD_Y = 4;

  const min = 0;
  const range = 3;

  const points = data.map((v, i) => [
    PAD_X + (i / (data.length - 1)) * (W - 2 * PAD_X),
    PAD_Y + (1 - (v - min) / range) * (H - 2 * PAD_Y),
  ]);

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ");
  const areaPath = `${linePath} L${points[points.length - 1][0]},${H} L${points[0][0]},${H} Z`;
  const last = points[points.length - 1];

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full flex-1"
      style={{ minHeight: 0 }}
      preserveAspectRatio="none"
    >
      <path d={areaPath} fill="rgba(31,122,99,0.07)" />
      <path d={linePath} fill="none" stroke="var(--color-primary)" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill="var(--color-primary)" />
    </svg>
  );
}

type GameweekOverview = {
  currentGameweek: Gameweek | null;
  entries: GameweekPlayer[];
  potmPlaces?: Record<string, 1 | 2>;
};

function GameweekDetail({ entry }: { entry: PlayerFormEntry }) {
  const { data, isLoading } = useSWR<GameweekOverview>(
    `/api/results/overview?gameweekId=${entry.gameweekId}`,
    fetcher
  );

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="ui-skeleton h-24" />
        <div className="ui-skeleton h-64" />
      </div>
    );
  }

  if (!data.currentGameweek) {
    return (
      <p className="text-sm text-[var(--color-text-secondary)]">No data found.</p>
    );
  }

  const { currentGameweek, entries } = data;
  const winner = getGameweekWinner(currentGameweek);
  const hasScore =
    typeof currentGameweek.darks_score === "number" &&
    typeof currentGameweek.whites_score === "number";

  const darksValue = hasScore ? String(currentGameweek.darks_score) : null;
  const whitesValue = hasScore ? String(currentGameweek.whites_score) : null;

  return (
    <div className="overflow-hidden rounded-[8px]">
      <div className="bg-[rgba(31,122,99,0.05)] px-4 pb-6 pt-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
          <div className="relative pb-6 text-left">
            <div className="text-3xl font-semibold tracking-[-0.04em] text-[var(--color-primary-dark)]">
              Darks
            </div>
            <span className={winnerPin(winner, "darks")}>Winners</span>
          </div>
          <div className="relative pb-6">
            <div className="flex items-start justify-center gap-3 pt-0.5 text-4xl font-semibold tracking-[-0.05em] text-[var(--color-text-secondary)]">
              <span className="inline-block min-w-[1ch] text-center">{darksValue ?? ""}</span>
              <span>-</span>
              <span className="inline-block min-w-[1ch] text-center">{whitesValue ?? ""}</span>
            </div>
            {winner === "draw" ? <span className={DRAW_PIN}>Draw</span> : null}
          </div>
          <div className="relative pb-6 text-right">
            <div className="text-3xl font-semibold tracking-[-0.04em] text-[var(--color-primary-dark)]">
              Whites
            </div>
<span className={`${winnerPin(winner, "whites")} left-auto right-0`}>Winners</span>
          </div>
        </div>
      </div>
      <div className="pb-5 pt-[10px]">
        <TeamsReadOnly
          entries={entries ?? []}
          winner={winner}
          showCounts={false}
          potmPlaces={data.potmPlaces}
        />
      </div>
    </div>
  );
}

// The form strip is as wide as the PPG trend line below and scrolls
// sideways. It opens on the newest games and renders older ones in batches
// as you scroll back, so long careers don't build every tile up front.
const FORM_BATCH = 10;
const FORM_TILE_W = 25;

function FormStrip({
  form,
  onSelect,
}: {
  form: PlayerFormEntry[];
  onSelect: (index: number) => void;
}) {
  const [visible, setVisible] = useState(Math.min(FORM_BATCH, form.length));
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const widthBeforeLoad = useRef<number | null>(null);

  // Open on the newest end (the right).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);

  // Older tiles are added on the left; keep the view where it was rather
  // than letting it jump by the width of the new batch.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || widthBeforeLoad.current === null) return;
    el.scrollLeft += el.scrollWidth - widthBeforeLoad.current;
    widthBeforeLoad.current = null;
  }, [visible]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || visible >= form.length) return;
    if (el.scrollLeft < FORM_TILE_W * 3) {
      widthBeforeLoad.current = el.scrollWidth;
      setVisible((count) => Math.min(count + FORM_BATCH, form.length));
    }
  };

  const hasOlder = visible < form.length;
  // form is newest first; show the newest `visible`, oldest on the left.
  const shown = form
    .slice(0, visible)
    .map((entry, index) => ({ entry, index }))
    .reverse();

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain [&::-webkit-scrollbar]:hidden"
      style={{
        scrollbarWidth: "none",
        // Fade the left edge while there's more to scroll back to.
        maskImage: hasOlder || visible > 6 ? "linear-gradient(to right, transparent, #000 13px)" : undefined,
        WebkitMaskImage: hasOlder || visible > 6 ? "linear-gradient(to right, transparent, #000 13px)" : undefined,
      }}
    >
      {shown.map(({ entry, index }) => (
        <div key={index} className="shrink-0" style={{ width: FORM_TILE_W }}>
          <FormTile result={entry.result} team={entry.team} onClick={() => onSelect(index)} />
        </div>
      ))}
    </div>
  );
}

// Longest run of wins, from the full form list (newest first).
const longestWinStreak = (form: PlayerFormEntry[]) => {
  let best = 0;
  let run = 0;
  for (const entry of form) {
    run = entry.result === "w" ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
};

function BestStreak({ wins, unbeaten }: { wins: number; unbeaten: number }) {
  return (
    <div>
      <p className={KICKER}>Best streak</p>
      <p className="mt-1 text-[20px] font-semibold leading-none tracking-[-0.03em] text-[var(--color-text)]">
        {wins} <span className="text-[13px] font-semibold text-[var(--color-text-secondary)]">{wins === 1 ? "win" : "wins"}</span>
      </p>
      {unbeaten > wins ? (
        <p className="mt-1 text-[11px] text-[var(--color-text-secondary)]">{unbeaten} unbeaten</p>
      ) : null}
    </div>
  );
}

const KICKER = "text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]";

function SectionHeader({
  label,
  meta,
  className,
}: {
  label: string;
  meta?: string;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-between gap-2 ${className ?? ""}`}>
      <p className={KICKER}>{label}</p>
      {meta ? (
        <p className="flex items-center gap-1 text-[10px] text-[var(--color-text-secondary)]">
          {meta}
        </p>
      ) : null}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-1.5 rounded-[8px] border border-[rgba(31,122,99,0.14)] bg-white p-3">
      {children}
    </div>
  );
}

function RankBadge({ badge, badgeClass, badgeStyle }: BadgeProps) {
  if (!badge) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-[2px] text-[8px] font-bold uppercase tracking-[0.08em] ${
        badgeClass ?? "bg-[rgba(31,122,99,0.12)] text-[var(--color-text)]"
      }`}
      style={badgeStyle}
    >
      {badge}
    </span>
  );
}

function Stat({
  value,
  label,
  topLabel,
  labelTone = "kicker",
  valueClass,
  badge,
  badgeClass,
  badgeStyle,
}: {
  value: string;
  label: string;
  topLabel?: string;
  labelTone?: "kicker" | "caption";
  valueClass?: string;
  badge?: string;
  badgeClass?: string;
  badgeStyle?: React.CSSProperties;
}) {
  return (
    <div className="px-3 first:pl-0 last:pr-0">
      {topLabel ? (
        <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
          {topLabel}
        </p>
      ) : null}
      <div className={`flex items-center gap-2 ${topLabel ? "mt-1" : ""}`}>
        <p
          className={`font-semibold tracking-[-0.03em] ${
            topLabel ? "text-[20px] leading-none" : "text-[17px]"
          } ${valueClass ?? "text-[var(--color-text)]"}`}
        >
          {value}
        </p>
        <RankBadge badge={badge} badgeClass={badgeClass} badgeStyle={badgeStyle} />
      </div>
      <p
        className={
          labelTone === "caption"
            ? "mt-1 text-[11px] font-normal text-[var(--color-text-secondary)] opacity-70"
            : "mt-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-secondary)]"
        }
      >
        {label}
      </p>
    </div>
  );
}

// The league row already holds this player's headline figures when the row is
// tapped, so the drawer can open showing them instead of a full skeleton. Only
// the parts that genuinely need the stats request stay as placeholders.
// Deliberately reuses SectionHeader / Card / RecordBar / Stat so it cannot
// drift visually from the loaded state below.
function PlayerDrawerPreview({ row, ppgRank }: { row: LeagueStatRow; ppgRank?: number }) {
  return (
    <>
      {/* No "Record" label: the games-played bar heads the drawer. */}
      <Card>
        <RecordBar w={row.w} d={row.d} l={row.l} />
        <div className="mt-3 grid grid-cols-3 divide-x divide-[rgba(15,61,52,0.08)]">
          <Stat
            value={row.gp > 0 ? `${Math.round(row.winPct)}%` : "-"}
            label="Win rate"
          />
          <Stat value="-" label="Biggest win" />
          <Stat value="-" label="Heaviest loss" />
        </div>
      </Card>

      <SectionHeader label="Form" meta="oldest → latest" className="mt-4" />
      <Card>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-4">
          <div>
            <p className={KICKER}>Best streak</p>
            <div className="mt-1 h-5 w-14 animate-pulse rounded bg-[rgba(15,61,52,0.1)]" />
          </div>
          <div className="grid grid-cols-5 gap-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-[38px] animate-pulse rounded-[3px] bg-[rgba(15,61,52,0.12)]" />
            ))}
          </div>
          <div className="col-span-2 my-3 h-px bg-[rgba(15,61,52,0.08)]" />
          <div>
            <p className={KICKER}>Points per game</p>
            <div className="mt-1 flex items-center gap-2">
              <p className="text-[20px] font-semibold leading-none tracking-[-0.03em] text-[var(--color-text)]">
                {row.ppg.toFixed(2)}
              </p>
              <RankBadge {...wordRankBadge(ppgRank)} />
            </div>
          </div>
          <div className="h-11 min-w-0 animate-pulse rounded bg-[rgba(15,61,52,0.08)]" />
        </div>
      </Card>
    </>
  );
}

// One neutral, softly bordered bar for games played. Row one is the total;
// row two, inside the same frame, is the W / D / L split in proportion.
function RecordBar({
  w,
  d,
  l,
  picks,
}: {
  w: number;
  d: number;
  l: number;
  /** Times picked for each side; shown as a mini split on the right. */
  picks?: { darks: number; whites: number };
}) {
  const total = w + d + l;
  if (total === 0) {
    return <p className="text-[11px] text-[var(--color-text-secondary)]">No data</p>;
  }
  const segments: { count: number; label: string; bg: string; text: string }[] = [
    { count: w, label: `${w} W`, bg: "var(--color-success)", text: "#ffffff" },
    { count: d, label: `${d}`, bg: "var(--color-draw)", text: "var(--color-text)" },
    { count: l, label: `${l} L`, bg: "var(--color-danger)", text: "#ffffff" },
  ];
  return (
    <div className="w-full rounded-[8px] border border-[rgba(15,61,52,0.12)] bg-[var(--off-white-green)] p-[3px]">
      <div className="flex items-center justify-between gap-2 pb-1.5 pl-2 pt-[3px]">
        <p className="text-[11px] font-bold text-[var(--color-text)]">
          {total}{" "}
          <span className="font-semibold text-[var(--color-text-secondary)]">
            {total === 1 ? "game played" : "games played"}
          </span>
        </p>
        {picks && picks.darks + picks.whites > 0 ? <TeamPicksMini {...picks} /> : null}
      </div>
      <div className="flex h-[26px] w-full overflow-hidden rounded-[5px]">
      {segments.map((segment) =>
        segment.count === 0 ? null : (
          <div
            key={segment.label}
            className="flex shrink-0 items-center justify-center overflow-hidden"
            style={{ width: `${(segment.count / total) * 100}%`, background: segment.bg }}
          >
            {/* Hide the label when the segment is too narrow to hold it. */}
            {(segment.count / total) * 100 >= 9 ? (
              <span
                className="whitespace-nowrap text-[11px] font-bold"
                style={{ color: segment.text }}
              >
                {segment.label}
              </span>
            ) : null}
          </div>
        )
      )}
      </div>
    </div>
  );
}

const RANK_BG: Record<1 | 2 | 3, string> = {
  1: "var(--color-rank-gold)",
  2: "var(--color-rank-silver)",
  3: "var(--color-rank-bronze)",
};

type BadgeProps = {
  badge?: string;
  badgeClass?: string;
  badgeStyle?: React.CSSProperties;
};

/** 1ST / 2ND / 3RD at the top, WORST at the bottom, plain "#12" in between. */
const wordRankBadge = (rank?: number, isWorst?: boolean): BadgeProps => {
  if (rank && rank <= 3) {
    return {
      badge: rank === 1 ? "1ST" : rank === 2 ? "2ND" : "3RD",
      badgeClass: "text-white",
      badgeStyle: { background: RANK_BG[rank as 1 | 2 | 3] },
    };
  }
  if (isWorst) {
    return { badge: "WORST", badgeClass: "bg-[var(--color-danger)] text-white" };
  }
  if (rank) return { badge: `#${rank}` };
  return {};
};

const weeksAgo = (date: string | null) => {
  if (!date) return "-";
  const weeks = Math.floor((Date.now() - new Date(date).getTime()) / (7 * 24 * 60 * 60 * 1000));
  return weeks < 1 ? "This wk" : `${weeks}w ago`;
};

export default function PlayerDrawer({
  playerId,
  row,
  ppgRank,
  avgGoalsRank,
  isWorstAttacker = false,
  avgConcededRank,
  isWorstDefender = false,
  totalGdRank,
}: {
  playerId: string;
  row?: LeagueStatRow;
  ppgRank?: number;
  avgGoalsRank?: number;
  isWorstAttacker?: boolean;
  avgConcededRank?: number;
  isWorstDefender?: boolean;
  totalGdRank?: number;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const { data, isLoading } = useSWR<PlayerStats>(
    `/api/players/${playerId}/stats`,
    fetcher
  );


  if (isLoading || !data) {
    // Paint what the league row already knows; the rest streams in behind it.
    if (row) return <PlayerDrawerPreview row={row} ppgRank={ppgRank} />;
    return (
      <div className="space-y-3">
        <div className="flex gap-3">
          <div className="shrink-0 space-y-1.5" style={{ width: FORM_W }}>
            <div className="h-3 w-10 animate-pulse rounded bg-[rgba(15,61,52,0.12)]" />
            <div className="flex gap-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="animate-pulse rounded-[3px] bg-[rgba(15,61,52,0.12)]" style={{ width: 25, height: 30 }} />
              ))}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="h-3 w-16 animate-pulse rounded bg-[rgba(15,61,52,0.12)]" />
            <div className="mt-1.5 h-[44px] animate-pulse rounded bg-[rgba(15,61,52,0.08)]" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-[8px] bg-[rgba(15,61,52,0.08)]" />
          ))}
        </div>
        <div className="h-[26px] animate-pulse rounded-full bg-[rgba(15,61,52,0.12)]" />
      </div>
    );
  }

  const selectedEntry = selectedIndex !== null ? data.form[selectedIndex] ?? null : null;

  const winRate = data.gamesPlayed > 0 ? data.record.w / data.gamesPlayed : null;
  const totalGd = data.goalsFor - data.goalsAgainst;

  return (
    <>
      {/* Record */}
      {/* No "Record" label: the games-played bar heads the drawer. */}
      <Card>
        <RecordBar
          w={data.record.w}
          d={data.record.d}
          l={data.record.l}
          picks={data.teamPicks}
        />
        <div className="mt-3 grid grid-cols-3 divide-x divide-[rgba(15,61,52,0.08)]">
          <Stat
            value={winRate !== null ? `${Math.round(winRate * 100)}%` : "-"}
            label="Win rate"
          />
          <Stat
            value={
              data.biggestWin
                ? `${data.biggestWin.goalsFor}–${data.biggestWin.goalsAgainst}`
                : "-"
            }
            label="Biggest win"
            valueClass={data.biggestWin ? "text-[var(--color-success)]" : undefined}
          />
          <Stat
            value={
              data.heaviestDefeat
                ? `${data.heaviestDefeat.goalsFor}–${data.heaviestDefeat.goalsAgainst}`
                : "-"
            }
            label="Heaviest loss"
            valueClass={data.heaviestDefeat ? "text-[var(--color-danger)]" : undefined}
          />
        </div>
      </Card>

      {/* Two rows on one grid, so the form tiles line up with the PPG trend:
          best streak | last 5 games, then points per game | trend line. */}
      <SectionHeader label="Form" meta="oldest → latest" className="mt-4" />
      <Card>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-4">
          <BestStreak wins={longestWinStreak(data.form)} unbeaten={data.longestUnbeaten} />
          {data.form.length === 0 ? (
            <p className="text-[11px] text-[var(--color-text-secondary)]">No data</p>
          ) : (
            <FormStrip form={data.form} onSelect={setSelectedIndex} />
          )}

          <div className="col-span-2 my-3 h-px bg-[rgba(15,61,52,0.08)]" />

          <div>
            <p className={KICKER}>Points per game</p>
            <div className="mt-1 flex items-center gap-2">
              <p className="text-[20px] font-semibold leading-none tracking-[-0.03em] text-[var(--color-text)]">
                {data.ppg.toFixed(2)}
              </p>
              <RankBadge {...wordRankBadge(ppgRank)} />
            </div>
          </div>
          <div className="h-11 min-w-0">
            <PpgSparkline data={data.ppgTrend} />
          </div>
        </div>
      </Card>

      {/* Goals per game */}
      <SectionHeader label="Goals per game" className="mt-4" />
      <Card>
        <div className="grid grid-cols-3 divide-x divide-[rgba(15,61,52,0.08)]">
          <Stat
            topLabel="Scored"
            value={String(data.avgGoalsPerGame)}
            label="Attack"
            labelTone="caption"
            {...wordRankBadge(avgGoalsRank, isWorstAttacker)}
          />
          <Stat
            topLabel="Conceded"
            value={String(data.avgConcededPerGame)}
            label="Defence"
            labelTone="caption"
            {...wordRankBadge(avgConcededRank, isWorstDefender)}
          />
          <Stat
            topLabel="Total GD"
            value={`${totalGd > 0 ? "+" : ""}${totalGd}`}
            label="Overall"
            labelTone="caption"
            valueClass={
              totalGd > 0
                ? "text-[var(--color-success)]"
                : totalGd < 0
                  ? "text-[var(--color-danger)]"
                  : undefined
            }
            {...wordRankBadge(totalGdRank)}
          />
        </div>
      </Card>

      {row ? (
        <>
          <SectionHeader label="Attendance" className="mt-4" />
          <Card>
            <div className="grid grid-cols-3 divide-x divide-[rgba(15,61,52,0.08)]">
              <Stat
                value={`${Math.round(row.attendancePct)}%`}
                label="All time"
                labelTone="caption"
              />
              <Stat
                value={`${Math.round(row.attendanceLast8Pct)}%`}
                label="Last 8"
                labelTone="caption"
              />
              <Stat
                value={weeksAgo(row.lastPlayedDate)}
                label="Last played"
                labelTone="caption"
              />
            </div>
          </Card>
        </>
      ) : null}

      {/* Best teammates + Toughest opponent, side by side */}
      {(data.bestTeammates.length > 0 || data.toughestOpponent) && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col">
            <SectionHeader label="Best teammates" />
            {data.bestTeammates.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-[var(--color-text-secondary)]">
                No data
              </p>
            ) : (
              <div className="mt-1.5 space-y-1">
                {data.bestTeammates.map((t) => (
                  <div key={t.id} className="flex items-center gap-1.5">
                    <span className="w-14 shrink-0 truncate text-[11px] font-medium text-[var(--color-text)]">
                      {t.name}
                    </span>
                    <div className="h-[18px] min-w-0 flex-1 overflow-hidden rounded-full bg-[rgba(15,61,52,0.08)]">
                      <div
                        className="flex h-full items-center justify-end overflow-hidden rounded-full bg-[var(--color-success)] px-1.5"
                        style={{ width: `${t.winRate * 100}%` }}
                      >
                        <span className="whitespace-nowrap text-[9px] font-bold text-white">
                          {Math.round(t.winRate * 100)}%
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-[10px] text-[var(--color-text-secondary)]">
                      {t.gp} GP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col">
            <SectionHeader label="Toughest opponent" />
            {!data.toughestOpponent ? (
              <p className="mt-1.5 text-[11px] text-[var(--color-text-secondary)]">
                No data
              </p>
            ) : (
              <div className="mt-1.5 flex flex-1 flex-col justify-center rounded-[8px] border border-[rgba(229,72,77,0.2)] bg-[var(--color-background)] px-2.5 py-2">
                <div className="flex items-baseline justify-between gap-1">
                  <p className="min-w-0 truncate text-[13px] font-semibold text-[var(--color-text)]">
                    {data.toughestOpponent.name}
                  </p>
                  <p className="shrink-0 text-lg font-bold tracking-[-0.03em] text-[var(--color-danger)]">
                    {Math.round(data.toughestOpponent.winRate * 100)}%
                  </p>
                </div>
                <div className="flex items-baseline justify-between gap-1">
                  <p className="text-[10px] text-[var(--color-text-secondary)]">
                    Lost {data.toughestOpponent.losses} of {data.toughestOpponent.gp}
                  </p>
                  <p className="shrink-0 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--color-text-secondary)]">
                    Win rate
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="pb-3" />

      <Modal
        isOpen={selectedIndex !== null}
        title={selectedEntry ? formatGameweekDate(selectedEntry.gameDate) : ""}
        onClose={() => setSelectedIndex(null)}
        closeVariant="icon"
        position="top"
        topOffsetClassName="pt-3"
        panelMaxHeightClassName="max-h-[calc(100dvh-1.5rem)]"
        onPrev={() => setSelectedIndex((i) => (i === null ? i : i + 1))}
        onNext={() => setSelectedIndex((i) => (i === null ? i : i - 1))}
        prevDisabled={selectedIndex === null || selectedIndex >= data.form.length - 1}
        nextDisabled={selectedIndex === null || selectedIndex <= 0}
      >
        {selectedEntry && <GameweekDetail entry={selectedEntry} />}
      </Modal>
    </>
  );
}
