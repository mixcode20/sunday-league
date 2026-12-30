import "server-only";

import {
  POSITIONS,
  POSITION_EDGE,
  isReadable,
  middleOf,
  type Position,
} from "@/lib/positions";
import type { InsightGame } from "@/lib/predictionInsights";
import type {
  MatchPositions,
  PositionShape,
  PositionTrends,
  TeamSide,
} from "@/lib/types";

// How each side lined up by self-declared position, and what past games say
// about positional imbalances, for the post-match report.
//
// Positions arrive slowly (players set them in Edit profile), so everything
// here is gated on coverage: a side only counts when most of its players
// have declared, and a trend is only reported once enough past games qualify.
// Positions are today's declarations applied to past line-ups: players rarely
// change role, and it's the only history there is.

/** Samples a trend needs before it's quoted. */
const MIN_TREND_SAMPLES = 5;

export type PlayerPositions = Map<
  string,
  { primary: Position | null; secondary: Position | null }
>;

const emptyCounts = () =>
  Object.fromEntries(POSITIONS.map((p) => [p.value, 0])) as Record<Position, number>;

export const shapeOf = (side: string[], positions: PlayerPositions): PositionShape => {
  const primary = emptyCounts();
  const cover = emptyCounts();
  let declared = 0;
  for (const id of side) {
    const player = positions.get(id);
    if (!player?.primary) continue;
    declared += 1;
    primary[player.primary] += 1;
    cover[player.primary] += 1;
    if (player.secondary) cover[player.secondary] += 1;
  }
  return { size: side.length, declared, primary, cover };
};

const round1 = (value: number) => Math.round(value * 10) / 10;

const trendsFrom = (games: InsightGame[], positions: PlayerPositions): PositionTrends => {
  const withDef = { games: 0, conceded: 0 };
  const withoutDef = { games: 0, conceded: 0 };
  const attack = { games: 0, hits: 0 };
  const middle = { games: 0, hits: 0 };

  for (const game of games) {
    const shapes: Record<TeamSide, PositionShape> = {
      darks: shapeOf(game.darks, positions),
      whites: shapeOf(game.whites, positions),
    };
    if (!isReadable(shapes.darks) || !isReadable(shapes.whites)) continue;

    if (game.goals) {
      for (const side of ["darks", "whites"] as const) {
        const conceded = side === "darks" ? game.goals.whites : game.goals.darks;
        const bucket = shapes[side].cover.def > 0 ? withDef : withoutDef;
        bucket.games += 1;
        bucket.conceded += conceded;
      }
      const attGap = shapes.darks.cover.att - shapes.whites.cover.att;
      if (Math.abs(attGap) >= POSITION_EDGE && game.goals.darks !== game.goals.whites) {
        attack.games += 1;
        if (attGap > 0 === game.goals.darks > game.goals.whites) attack.hits += 1;
      }
    }

    const midGap = middleOf(shapes.darks) - middleOf(shapes.whites);
    if (Math.abs(midGap) >= POSITION_EDGE) {
      middle.games += 1;
      if (game.margin !== 0 && midGap > 0 === game.margin > 0) middle.hits += 1;
    }
  }

  return {
    defence:
      withDef.games >= MIN_TREND_SAMPLES && withoutDef.games >= MIN_TREND_SAMPLES
        ? {
            withDefender: round1(withDef.conceded / withDef.games),
            withoutDefender: round1(withoutDef.conceded / withoutDef.games),
            teamGames: withDef.games + withoutDef.games,
          }
        : null,
    attack: attack.games >= MIN_TREND_SAMPLES ? attack : null,
    middle: middle.games >= MIN_TREND_SAMPLES ? middle : null,
  };
};

export const buildPositions = (
  games: InsightGame[],
  thisWeek: Record<TeamSide, string[]>,
  positions: PlayerPositions
): MatchPositions => ({
  sides: {
    darks: shapeOf(thisWeek.darks, positions),
    whites: shapeOf(thisWeek.whites, positions),
  },
  trends: trendsFrom(games, positions),
});
