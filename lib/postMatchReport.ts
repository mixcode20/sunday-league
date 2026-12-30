import { POSITION_EDGE, isReadable, middleOf } from "@/lib/positions";
import type {
  InsightCheck,
  MatchInsight,
  MatchPositions,
  MatchPrediction,
  TeamSide,
  Winner,
} from "@/lib/types";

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

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// How the line-ups by declared position matched the score. Silent on shape
// until most of both sides have set a position; trends are only quoted once
// enough past games back them up.
const positionLines = (positions: MatchPositions | undefined, result: Result): ReportLine[] => {
  if (!positions) return [];
  const { sides, trends } = positions;
  const declared = sides.darks.declared + sides.whites.declared;
  const size = sides.darks.size + sides.whites.size;
  if (!isReadable(sides.darks) || !isReadable(sides.whites)) {
    return [
      {
        tone: "neutral",
        text: `Only ${declared} of ${size} players have set a position, so no positional read yet. Add yours in your profile.`,
      },
    ];
  }

  const lines: ReportLine[] = [];
  const hasGoals = result.darksScore !== null && result.whitesScore !== null;
  const scored = (team: TeamSide) => goalsFor(team, result)!;

  // At the back: nobody who defends, or a clear gap in who can.
  const defD = sides.darks.cover.def;
  const defW = sides.whites.cover.def;
  if (hasGoals && (Math.abs(defD - defW) >= POSITION_EDGE || (defD === 0) !== (defW === 0))) {
    const thin: TeamSide = defD < defW ? "darks" : "whites";
    const solid = other(thin);
    const thinConceded = scored(solid);
    const solidConceded = scored(thin);
    const thinLabel =
      sides[thin].cover.def === 0
        ? `None of the ${teamName(thin)} list defence`
        : `${teamName(thin)} had ${sides[thin].cover.def} who can defend to ${teamName(solid)}' ${sides[solid].cover.def}`;
    const trend =
      trends.defence && sides[thin].cover.def === 0
        ? ` Across ${trends.defence.teamGames} past line-ups, sides without a defender let in ${trends.defence.withoutDefender} on average, ${trends.defence.withDefender} with one.`
        : "";
    if (thinConceded === solidConceded) {
      lines.push({ tone: "neutral", text: `${thinLabel}, yet both sides conceded ${thinConceded}.${trend}` });
    } else {
      lines.push(
        thinConceded > solidConceded
          ? { tone: "good", text: `${thinLabel}, and it showed: they conceded ${thinConceded} to ${solidConceded}.${trend}` }
          : { tone: "bad", text: `${thinLabel}, but they conceded fewer (${thinConceded} to ${solidConceded}).${trend}` }
      );
    }
  }

  // Up front: a clear gap in who plays in attack.
  const attD = sides.darks.cover.att;
  const attW = sides.whites.cover.att;
  if (hasGoals && Math.abs(attD - attW) >= POSITION_EDGE) {
    const heavy: TeamSide = attD > attW ? "darks" : "whites";
    const light = other(heavy);
    const label = `${teamName(heavy)} had ${sides[heavy].cover.att} who play up front to ${teamName(light)}' ${sides[light].cover.att}`;
    const trend = trends.attack
      ? ` Sides with that edge have outscored the other in ${trends.attack.hits} of ${plural(trends.attack.games, "past game")}.`
      : "";
    const heavyGoals = scored(heavy);
    const lightGoals = scored(light);
    if (heavyGoals === lightGoals) {
      lines.push({ tone: "neutral", text: `${label}, but goals were level at ${heavyGoals}.${trend}` });
    } else {
      lines.push(
        heavyGoals > lightGoals
          ? { tone: "good", text: `${label} and outscored them ${heavyGoals}–${lightGoals}.${trend}` }
          : { tone: "bad", text: `${label}, but ${teamName(light)} outscored them ${lightGoals}–${heavyGoals}.${trend}` }
      );
    }
  }

  // Midfield: works for result-only games too.
  const midD = middleOf(sides.darks);
  const midW = middleOf(sides.whites);
  if (result.winner && Math.abs(midD - midW) >= POSITION_EDGE) {
    const busy: TeamSide = midD > midW ? "darks" : "whites";
    const label = `${teamName(busy)} had more in midfield (${Math.max(midD, midW)} to ${Math.min(midD, midW)})`;
    const trend = trends.middle
      ? ` Sides with a midfield edge have won ${trends.middle.hits} of ${plural(trends.middle.games, "past game")}.`
      : "";
    lines.push(
      result.winner === "draw"
        ? { tone: "neutral", text: `${label} but couldn't turn it into a win.${trend}` }
        : result.winner === busy
          ? { tone: "good", text: `${label} and won.${trend}` }
          : { tone: "bad", text: `${label} but lost.${trend}` }
    );
  }

  if (lines.length === 0) {
    lines.push({
      tone: "neutral",
      text: "Evenly matched on positions: no clear edge at the back, in midfield or up front.",
    });
  }
  return lines;
};

export const buildPostMatchReport = (
  prediction: MatchPrediction,
  result: Result
): PostMatchReport | null => {
  if (!result.winner) return null;
  const lines = prediction.insights
    .map((insight) => lineFor(insight, result))
    .filter((line): line is ReportLine => line !== null);
  // Older cached predictions may predate positions.
  lines.push(...positionLines(prediction.positions, result));
  return { headline: headlineFor(prediction, result), lines };
};
