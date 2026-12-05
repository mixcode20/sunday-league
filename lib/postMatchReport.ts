import type { InsightCheck, MatchInsight, MatchPrediction, TeamSide, Winner } from "@/lib/types";

// After the organiser enters the result: how did the pre-match call and each
// "thing to watch" hold up? Plain function, so it runs wherever the
// prediction and the score are already loaded.

export type ReportLine = { tone: "good" | "bad" | "neutral"; text: string };
export type PostMatchReport = { headline: string; lines: ReportLine[] };

type Result = {
  darksScore: number | null;
  whitesScore: number | null;
  winner: Winner | null;
};

const teamName = (team: TeamSide) => (team === "darks" ? "Darks" : "Whites");
const other = (team: TeamSide): TeamSide => (team === "darks" ? "whites" : "darks");
const scoreline = (result: Result, lead: TeamSide) =>
  result.darksScore === null || result.whitesScore === null
    ? ""
    : lead === "darks"
      ? ` ${result.darksScore}–${result.whitesScore}`
      : ` ${result.whitesScore}–${result.darksScore}`;

const headlineFor = (prediction: MatchPrediction, result: Result): string => {
  const { winner } = result;
  if (!winner) return "";
  const margin =
    result.darksScore !== null && result.whitesScore !== null
      ? Math.abs(result.darksScore - result.whitesScore)
      : null;

  if (winner === "draw") {
    return prediction.favourite
      ? `Honours even${scoreline(result, "darks")}. ${teamName(prediction.favourite)} were favoured but couldn't find a winner.`
      : `Honours even${scoreline(result, "darks")}, exactly as tight as billed.`;
  }

  const won = scoreline(result, winner);
  if (!prediction.favourite) {
    if (margin !== null && margin >= 5) {
      return `Billed as too close to call, but ${teamName(winner)} ran away with it${won}.`;
    }
    return `As billed, a tight one: ${teamName(winner)} edged it${won}.`;
  }
  return prediction.favourite === winner
    ? `Form held. ${teamName(winner)} were favoured and won${won}.`
    : `Upset! ${teamName(winner)} beat the favourites${won}.`;
};

const goalsFor = (team: TeamSide, result: Result) =>
  team === "darks" ? result.darksScore : result.whitesScore;

const lineFor = (insight: MatchInsight, result: Result): ReportLine | null => {
  const check: InsightCheck = insight.check;
  if (check.kind === "win") {
    if (!result.winner) return null;
    if (insight.kind === "rivalry") {
      const [leader, trailer] = insight.title.split(" vs ");
      if (result.winner === "draw") {
        return { tone: "neutral", text: `${leader} and ${trailer} shared the spoils this time.` };
      }
      return result.winner === check.team
        ? { tone: "good", text: `${leader}'s side got the better of ${trailer} again.` }
        : { tone: "bad", text: `${trailer} finally got one over ${leader}.` };
    }
    const trio = `The ${insight.title} trio`;
    if (result.winner === "draw") {
      return { tone: "neutral", text: `${trio} had to settle for a draw.` };
    }
    return result.winner === check.team
      ? { tone: "good", text: `${trio} won again.` }
      : { tone: "bad", text: `${trio} came unstuck this time.` };
  }

  // Goal checks need a scoreline; result-only games skip them.
  if (result.darksScore === null || result.whitesScore === null) return null;
  const pair = insight.title.replace(/ (up front|at the back)$/, "");

  // Within half a goal of what was expected: neither a hit nor a miss.
  const AS_EXPECTED = 0.5;

  if (check.kind === "scored_above") {
    const scored = goalsFor(check.team, result)!;
    if (Math.abs(scored - check.baseline) < AS_EXPECTED) {
      return { tone: "neutral", text: `${pair}: ${teamName(check.team)} scored ${scored}, about as expected (${check.baseline}).` };
    }
    return scored > check.baseline
      ? { tone: "good", text: `${pair} delivered: ${teamName(check.team)} scored ${scored} (expected ${check.baseline}).` }
      : { tone: "bad", text: `${pair} were kept quiet: ${teamName(check.team)} scored ${scored} (expected ${check.baseline}).` };
  }

  const conceded = goalsFor(other(check.team), result)!;
  if (Math.abs(conceded - check.baseline) < AS_EXPECTED) {
    return { tone: "neutral", text: `${pair}: ${teamName(check.team)} conceded ${conceded}, about as expected (${check.baseline}).` };
  }
  return conceded < check.baseline
    ? { tone: "good", text: `${pair} held firm: ${teamName(check.team)} conceded ${conceded} (expected ${check.baseline}).` }
    : { tone: "bad", text: `${pair} were breached: ${teamName(check.team)} conceded ${conceded} (expected ${check.baseline}).` };
};

export const buildPostMatchReport = (
  prediction: MatchPrediction,
  result: Result
): PostMatchReport | null => {
  if (!result.winner) return null;
  const lines = prediction.insights
    .map((insight) => lineFor(insight, result))
    .filter((line): line is ReportLine => line !== null);
  return { headline: headlineFor(prediction, result), lines };
};
