"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR, { preload } from "swr";
import TeamsReadOnly from "@/components/TeamsReadOnly";
import MatchPreview from "@/components/MatchPreview";
import { buildPostMatchReport, type PostMatchReport } from "@/lib/postMatchReport";
import type { Gameweek, MatchPrediction, ResultsOverview, Winner } from "@/lib/types";
import { formatGameweekDate, getGameweekWinner } from "@/lib/utils";
import { fetcher, debugPerfEnabled } from "@/lib/swr";

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={direction === "left" ? "M11.5 5.5 7 10l4.5 4.5" : "M8.5 5.5 13 10l-4.5 4.5"} />
    </svg>
  );
}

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

const buildSummary = (gameweek: Gameweek) => {
  const hasScore =
    typeof gameweek.darks_score === "number" &&
    typeof gameweek.whites_score === "number";
  const winner = getGameweekWinner(gameweek);

  if (hasScore) {
    return {
      hasScore: true,
      darksValue: String(gameweek.darks_score),
      whitesValue: String(gameweek.whites_score),
      winner,
    };
  }

  return {
    hasScore: false,
    darksValue: null,
    whitesValue: null,
    winner,
  };
};

// What the model said before kick-off, from games before this one only,
// shown under the organiser's result with whether the call held up.
function PreMatchPrediction({
  gameweekId,
  winner,
  darksScore,
  whitesScore,
}: {
  gameweekId: string;
  winner: Winner | null;
  darksScore: number | null;
  whitesScore: number | null;
}) {
  const { data } = useSWR<{ prediction: MatchPrediction | null }>(
    `/api/gameweeks/${gameweekId}/prediction`,
    fetcher,
    { revalidateOnFocus: false }
  );
  // Guard against a previous gameweek's call showing while this one loads.
  const prediction = data?.prediction;
  if (!prediction || prediction.gameweekId !== gameweekId) return null;
  const report = buildPostMatchReport(prediction, { darksScore, whitesScore, winner });
  return (
    <>
      <div className="border-t border-[rgba(31,122,99,0.1)] px-4 pb-6 pt-5 sm:px-6">
        <p className="ui-kicker">Pre-match prediction</p>
        <div className="mt-3">
          <MatchPreview prediction={prediction} winner={winner} primaryOnly />
        </div>
      </div>
      {report ? <PostMatchReportCard report={report} /> : null}
    </>
  );
}

// Responds to the pre-match call and each "thing to watch" with how it went.
function PostMatchReportCard({ report }: { report: PostMatchReport }) {
  return (
    <div className="border-t border-[rgba(31,122,99,0.1)] px-4 pb-6 pt-5 sm:px-6">
      <p className="ui-kicker">Post-match report</p>
      <p className="mt-2 text-[15px] font-semibold leading-snug text-[var(--color-text)]">
        {report.headline}
      </p>
      {report.lines.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {report.lines.map((line) => (
            <li key={line.text} className="flex gap-2.5 text-[13px] leading-snug">
              <span
                className={`mt-[3px] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                  line.tone === "good"
                    ? "bg-[var(--color-success)]"
                    : line.tone === "bad"
                      ? "bg-[var(--color-danger)]"
                      : "bg-[var(--color-text-secondary)]"
                }`}
                aria-hidden="true"
              >
                {line.tone === "good" ? "✓" : line.tone === "bad" ? "✕" : "–"}
              </span>
              <span className="text-[var(--color-text)]">{line.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function ResultsPageClient({
  fallback,
  fallbackGameweekId = null,
}: {
  fallback?: ResultsOverview;
  fallbackGameweekId?: string | null;
}) {
  const searchParams = useSearchParams();
  const gameweekId = searchParams.get("gameweekId");
  const routeTimerArmed = useRef(false);
  const routeLabel = "route:results";
  const previousGameweekId = useRef<string | null>(gameweekId);

  useEffect(() => {
    if (!debugPerfEnabled || routeTimerArmed.current) return;
    console.time(routeLabel);
    routeTimerArmed.current = true;
  }, []);

  useEffect(() => {
    if (previousGameweekId.current === gameweekId) return;
    previousGameweekId.current = gameweekId;
    if (!debugPerfEnabled) return;
    console.time(routeLabel);
    routeTimerArmed.current = true;
  }, [gameweekId]);

  const key = gameweekId
    ? `/api/results/overview?gameweekId=${gameweekId}`
    : "/api/results/overview";
  // Only seed from the server payload for the gameweek it was fetched for;
  // navigating to another gameweek must fetch rather than reuse it.
  const { data, error } = useSWR<ResultsOverview>(key, fetcher, {
    fallbackData: gameweekId === fallbackGameweekId ? fallback : undefined,
    // Only skip the mount fetch when the server payload matches this gameweek.
    revalidateOnMount: gameweekId !== fallbackGameweekId,
    keepPreviousData: true,
    revalidateOnFocus: false,
  });

  useEffect(() => {
    if (!debugPerfEnabled || !data || !routeTimerArmed.current) return;
    console.timeEnd(routeLabel);
    routeTimerArmed.current = false;
  }, [data]);

  useEffect(() => {
    if (!data) return;

    // Warm both neighbours, results and prediction, so the arrows feel instant.
    for (const id of [data.olderId, data.newerId]) {
      if (!id) continue;
      preload(`/api/results/overview?gameweekId=${id}`, fetcher);
      preload(`/api/gameweeks/${id}/prediction`, fetcher);
    }
  }, [data]);

  if (error) {
    return (
      <div className="ui-banner ui-banner-danger">
        Failed to load results. Please refresh.
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-6">
        <div className="ui-skeleton h-24" />
        <div className="ui-skeleton h-72" />
      </div>
    );
  }

  if (!data.currentGameweek) {
    return (
      <div className="ui-card p-6">
        <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--color-primary-dark)]">
          Results
        </h2>
        <p className="text-sm text-[var(--color-text-secondary)]">No results yet.</p>
      </div>
    );
  }

  const { currentGameweek, entries, olderId, newerId, votingClosed, potmPlaces } = data;
  const normalized = entries ?? [];
  const summary = buildSummary(currentGameweek);

  return (
    <section className="ui-card overflow-hidden pt-6">
      <div className="flex items-center justify-between gap-3 px-6">
        <Link
          href={olderId ? `/history?gameweekId=${olderId}` : "#"}
          prefetch
          className={`ui-icon-btn ${
            olderId
              ? "border-[rgba(31,122,99,0.18)] bg-[rgba(31,122,99,0.06)] text-[var(--color-primary-dark)]"
              : "pointer-events-none border-transparent text-[var(--color-text-secondary)] opacity-40"
          }`}
          aria-disabled={!olderId}
        >
          <ChevronIcon direction="left" />
        </Link>
        <div className="text-center">
          <p className="ui-kicker">Results</p>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--color-primary-dark)] sm:text-2xl">
            {formatGameweekDate(currentGameweek.game_date)}
          </h2>
        </div>
        <Link
          href={newerId ? `/history?gameweekId=${newerId}` : "#"}
          prefetch
          className={`ui-icon-btn ${
            newerId
              ? "border-[rgba(31,122,99,0.18)] bg-[rgba(31,122,99,0.06)] text-[var(--color-primary-dark)]"
              : "pointer-events-none border-transparent text-[var(--color-text-secondary)] opacity-40"
          }`}
          aria-disabled={!newerId}
        >
          <ChevronIcon direction="right" />
        </Link>
      </div>

      <div className="mt-6 border-t border-[rgba(31,122,99,0.1)] bg-[var(--color-surface)] px-4 pb-6 pt-5 sm:px-6">
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:gap-5">
          <div className="relative pb-6 text-left">
            <div className="text-3xl font-semibold tracking-[-0.04em] text-[var(--color-primary-dark)] sm:text-5xl">
              Darks
            </div>
            <span className={winnerPin(summary.winner, "darks")}>Winners</span>
          </div>

          <div className="relative pb-6">
            <div className="flex items-start justify-center gap-3 pt-0.5 text-4xl font-semibold tracking-[-0.05em] text-[var(--color-text-secondary)] sm:gap-5 sm:text-6xl">
              <span className="inline-block min-w-[1ch] text-center">
                {summary.darksValue ?? ""}
              </span>
              <span>-</span>
              <span className="inline-block min-w-[1ch] text-center">
                {summary.whitesValue ?? ""}
              </span>
            </div>
            {summary.winner === "draw" ? (
              <span className={DRAW_PIN}>Draw</span>
            ) : null}
          </div>

          <div className="relative pb-6 text-right">
            <div className="text-3xl font-semibold tracking-[-0.04em] text-[var(--color-primary-dark)] sm:text-5xl">
              Whites
            </div>
            <span className={`${winnerPin(summary.winner, "whites")} left-auto right-0`}>
              Winners
            </span>
          </div>
        </div>

        {votingClosed ? null : (
          <Link
            href={`/vote/${currentGameweek.id}`}
            prefetch
            className="mt-2 flex items-center justify-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-[0.08em] text-[var(--color-success)] transition hover:opacity-75"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--color-success)] opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--color-success)]" />
            </span>
            MOTM voting <span className="underline decoration-2 underline-offset-2">open</span>
          </Link>
        )}
      </div>

      <div className="bg-[rgba(31,122,99,0.05)] pb-5 pt-[10px] sm:pb-6 sm:pt-[14px]">
        <TeamsReadOnly
          entries={normalized}
          winner={summary.winner}
          showCounts={false}
          potmPlaces={potmPlaces}
          gameweekId={currentGameweek.id}
        />
      </div>

      <PreMatchPrediction
        gameweekId={currentGameweek.id}
        winner={summary.winner}
        darksScore={currentGameweek.darks_score}
        whitesScore={currentGameweek.whites_score}
      />
    </section>
  );
}
