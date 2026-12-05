"use client";

import type {
  MatchInsight,
  MatchPrediction,
  PredictionDuo,
  TeamChemistry,
  TeamSide,
  Winner,
} from "@/lib/types";

const pct = (value: number) => `${Math.round(value * 100)}%`;
const teamName = (team: TeamSide) => (team === "darks" ? "Darks" : "Whites");
const duoLine = (duo: PredictionDuo) => `${duo.a} & ${duo.b}`;
const recordLine = (duo: PredictionDuo) => `${duo.w}W ${duo.d}D ${duo.l}L`;

const VERDICT_COPY: Record<
  MatchPrediction["verdict"],
  (favourite: TeamSide | null) => { title: string; body: string }
> = {
  too_close: () => ({
    title: "Too close to call",
    body: "History can't separate these sides: well-balanced teams.",
  }),
  slight_edge: (favourite) => ({
    title: `Slight edge: ${favourite ? teamName(favourite) : "neither"}`,
    body: "Past results lean one way, but only just.",
  }),
  favoured: (favourite) => ({
    title: `${favourite ? teamName(favourite) : "Neither"} favoured`,
    body: "Past results point clearly one way.",
  }),
};

// Darks | Draw | Whites, as one bar.
function ChanceBar({ prediction }: { prediction: MatchPrediction }) {
  const { darks, draw, whites } = prediction.chances;
  return (
    <div>
      <div className="flex items-end justify-between text-[var(--color-text)]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
            Darks
          </p>
          <p className="text-2xl font-semibold leading-none tracking-[-0.03em]">
            {pct(darks)}
          </p>
        </div>
        <div className="text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
            Draw
          </p>
          <p className="text-base font-semibold leading-none text-[var(--color-text-secondary)]">
            {pct(draw)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
            Whites
          </p>
          <p className="text-2xl font-semibold leading-none tracking-[-0.03em]">
            {pct(whites)}
          </p>
        </div>
      </div>
      <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full border border-[rgba(15,61,52,0.12)]">
        <div
          className="bg-[var(--color-primary-dark)]"
          style={{ width: pct(darks) }}
        />
        <div className="bg-[var(--color-draw)]" style={{ width: pct(draw) }} />
        <div className="bg-white" style={{ width: pct(whites) }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-[var(--color-text-secondary)]">
        <span>
          <span className="font-semibold text-[var(--color-text)]">
            {prediction.odds.darks.fractional}
          </span>{" "}
          · {prediction.odds.darks.decimal.toFixed(2)}
        </span>
        <span>
          <span className="font-semibold text-[var(--color-text)]">
            {prediction.odds.draw.fractional}
          </span>
        </span>
        <span>
          <span className="font-semibold text-[var(--color-text)]">
            {prediction.odds.whites.fractional}
          </span>{" "}
          · {prediction.odds.whites.decimal.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

const INSIGHT_LABEL: Record<MatchInsight["kind"], string> = {
  attack: "Attack",
  defence: "Defence",
  trio: "Trio",
  rivalry: "Rivalry",
  watch: "Watch",
};

// Standout combinations in these line-ups, tagged by team.
function ThingsToWatch({ insights }: { insights: MatchInsight[] }) {
  if (insights.length === 0) return null;
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
        Things to watch
      </p>
      <ul className="mt-2 space-y-2.5">
        {insights.map((insight) => (
          <li key={`${insight.kind}-${insight.team}-${insight.title}`} className="flex gap-2.5">
            <span
              className={`mt-0.5 inline-flex h-5 w-[64px] shrink-0 items-center justify-center rounded-full text-[9px] font-bold uppercase tracking-[0.08em] ${
                insight.team === "darks"
                  ? "bg-[var(--color-primary-dark)] text-white"
                  : insight.team === "whites"
                    ? "border border-[var(--color-border)] bg-white text-[var(--color-text)]"
                    : "bg-[rgba(232,184,75,0.25)] text-[var(--color-primary-dark)]"
              }`}
            >
              {INSIGHT_LABEL[insight.kind]}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold leading-snug text-[var(--color-text)]">
                {insight.title}
              </span>
              <span className="block text-[11px] leading-snug text-[var(--color-text-secondary)]">
                {insight.detail}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChemistryColumn({
  team,
  chemistry,
}: {
  team: TeamSide;
  chemistry: TeamChemistry;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
        {teamName(team)}
      </p>
      <p className="mt-1 text-[13px] text-[var(--color-text)]">
        <span className="font-semibold">
          {chemistry.pairWinRate === null ? "-" : pct(chemistry.pairWinRate)}
        </span>{" "}
        <span className="text-[var(--color-text-secondary)]">
          pair win rate
        </span>
      </p>
      <p className="text-[11px] text-[var(--color-text-secondary)]">
        {chemistry.newPairs} of {chemistry.pairs} pairings new
      </p>
      {chemistry.bestDuo ? (
        <p className="mt-2 text-[11px] leading-snug text-[var(--color-text)]">
          <span className="text-[var(--color-rank-gold)]" aria-hidden="true">
            ★{" "}
          </span>
          <span className="font-semibold">{duoLine(chemistry.bestDuo)}</span>
          <span className="block text-[var(--color-text-secondary)]">
            {recordLine(chemistry.bestDuo)} together
          </span>
        </p>
      ) : null}
      {chemistry.shakiestDuo ? (
        <p className="mt-1.5 text-[11px] leading-snug text-[var(--color-text)]">
          <span className="text-[var(--color-danger)]" aria-hidden="true">
            ▾{" "}
          </span>
          <span className="font-semibold">
            {duoLine(chemistry.shakiestDuo)}
          </span>
          <span className="block text-[var(--color-text-secondary)]">
            {recordLine(chemistry.shakiestDuo)} together
          </span>
        </p>
      ) : null}
    </div>
  );
}

// After the game: was the call right? A "too close" call is never wrong; it
// said it couldn't tell.
const outcomeLine = (prediction: MatchPrediction, winner: Winner | null) => {
  if (!winner) return null;
  const result =
    winner === "draw" ? "It was a draw" : `${teamName(winner)} won`;
  if (!prediction.favourite)
    return {
      text: `${result}. Called too close to call.`,
      tone: "neutral" as const,
    };
  return prediction.favourite === winner
    ? { text: `${result}. Called it.`, tone: "good" as const }
    : { text: `${result}. An upset.`, tone: "bad" as const };
};

export default function MatchPreview({
  prediction,
  winner = null,
  primaryOnly = false,
}: {
  prediction: MatchPrediction;
  /** Set on the results page to say whether the pre-match call was right. */
  winner?: Winner | null;
  /** Chances, odds and verdict only: no chemistry or method notes. */
  primaryOnly?: boolean;
}) {
  const verdict = VERDICT_COPY[prediction.verdict](prediction.favourite);
  const outcome = outcomeLine(prediction, winner);
  const { correct, total } = prediction.backtest;

  return (
    <div className="space-y-4">
      <ChanceBar prediction={prediction} />

      <div className="rounded-[8px] bg-[rgba(15,61,52,0.05)] px-3 py-2.5">
        <p className="text-sm font-semibold text-[var(--color-text)]">
          <span aria-hidden="true">⚖ </span>
          {verdict.title}
        </p>
        <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
          {verdict.body}
        </p>
        {outcome ? (
          <p
            className={`mt-1.5 text-xs font-semibold ${
              outcome.tone === "good"
                ? "text-[var(--color-success)]"
                : outcome.tone === "bad"
                  ? "text-[var(--color-danger)]"
                  : "text-[var(--color-text)]"
            }`}
          >
            {outcome.text}
          </p>
        ) : null}
      </div>

      {primaryOnly ? null : <ThingsToWatch insights={prediction.insights} />}

      {primaryOnly ? null : (
        <div>
          <div className="grid grid-cols-2 gap-4">
            <ChemistryColumn team="darks" chemistry={prediction.chemistry.darks} />
            <ChemistryColumn team="whites" chemistry={prediction.chemistry.whites} />
          </div>
          <p className="mt-3 text-[11px] italic text-[var(--color-text-secondary)]">
            Past records together, not a forecast: these patterns haven&apos;t predicted results
            so far.
          </p>
        </div>
      )}

      {primaryOnly ? null : (
        <details className="group text-xs text-[var(--color-text-secondary)]">
          <summary className="cursor-pointer list-none font-semibold text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
            <span
              className="inline-block transition-transform group-open:rotate-90"
              aria-hidden="true"
            >
              ›
            </span>{" "}
            How this works
          </summary>
          <div className="mt-2 space-y-1.5 leading-relaxed">
            <p>
              Each player gets a rating from every past game: how the goal
              margin moved with them on the pitch, given who they played with
              and against. That&apos;s where teammate combinations come in.
            </p>
            <p>
              On paper,{" "}
              {prediction.onPaper.team
                ? `${teamName(prediction.onPaper.team)} are ${prediction.onPaper.goals} goals better`
                : "the sides are level"}
              . But re-predicting past games, the ratings called {correct} of{" "}
              {total} right, so the chances above only move as far from 50/50 as
              that record has earned.
            </p>
            <p>
              Based on {prediction.basedOnGames} games before this one. Odds are
              fair odds with no bookmaker cut. For fun, not for betting.
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
