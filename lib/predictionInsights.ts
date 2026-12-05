import "server-only";

import type { MatchInsight, TeamSide } from "@/lib/types";

// "Things to watch": standout partnerships in this week's line-ups.
//
// Partnerships, not players. A raw "Darks score 13 when A and B play" mostly
// measures whichever of them is good: a strong player lifts every pair he's
// in, so one name ended up in every callout. Instead, each pair is compared
// with what the two of them produce APART:
//
//   expected together = usual + (A apart - usual) + (B apart - usual)
//   lift              = together - expected
//
// A great player with an ordinary partner scores ~0. Only pairs (and trios)
// that do better together than their separate records predict get called
// out, and any one player appears at most once per report.
//
// Descriptive, not predictive: none of this moves the win chances.

export type InsightGame = {
  darks: string[];
  whites: string[];
  margin: number;
  /** null for result-only games, which still count for win/loss. */
  goals: { darks: number; whites: number } | null;
};

const MIN_TOGETHER_SCORED = 4;
const MIN_APART_SCORED = 3;
const MIN_TRIO_GAMES = 3;
const MIN_RIVALRY_MEETINGS = 4;
// Lifts must be at least this share of a usual team score (~1.4 goals).
const GOAL_LIFT_SHARE = 0.15;
const TRIO_LIFT = 0.2;
const RIVALRY_GAP = 3;

type Appearance = { side: TeamSide; gf: number | null; ga: number | null; result: number };

const combos = <T,>(items: T[], size: number): T[][] => {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [head, ...rest] = items;
  return [...combos(rest, size - 1).map((c) => [head, ...c]), ...combos(rest, size)];
};

const teamName = (team: TeamSide) => (team === "darks" ? "Darks" : "Whites");
const teamPossessive = (team: TeamSide) => `${teamName(team)}'`;
const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;
// Smoothed win rate so a lucky 2-0 doesn't outrank 9 wins in 12.
const smoothedRate = (wins: number, games: number) => (wins + 2) / (games + 4);

export const buildInsights = (
  games: InsightGame[],
  thisWeek: Record<TeamSide, string[]>,
  names: Map<string, string>
): MatchInsight[] => {
  const name = (id: string) => names.get(id) ?? "?";
  const joinNames = (ids: string[]) =>
    ids.length === 2
      ? `${name(ids[0])} & ${name(ids[1])}`
      : `${ids.slice(0, -1).map(name).join(", ")} & ${name(ids[ids.length - 1])}`;

  const scoredGames = games.filter((g) => g.goals);
  const usual =
    scoredGames.reduce((sum, g) => sum + g.goals!.darks + g.goals!.whites, 0) /
    Math.max(scoredGames.length * 2, 1);
  const minGoalLift = usual * GOAL_LIFT_SHARE;

  // Every game each of this week's players played, from their side's view.
  const everyone = [...thisWeek.darks, ...thisWeek.whites];
  const history = new Map<string, { game: InsightGame; a: Appearance }[]>();
  for (const id of everyone) history.set(id, []);
  for (const game of games) {
    for (const side of ["darks", "whites"] as const) {
      const sign = side === "darks" ? 1 : -1;
      for (const id of game[side]) {
        const list = history.get(id);
        if (!list) continue;
        list.push({
          game,
          a: {
            side,
            gf: game.goals ? (side === "darks" ? game.goals.darks : game.goals.whites) : null,
            ga: game.goals ? (side === "darks" ? game.goals.whites : game.goals.darks) : null,
            result: game.margin * sign,
          },
        });
      }
    }
  }
  const sameSide = (game: InsightGame, side: TeamSide, ids: string[]) =>
    ids.every((id) => game[side].includes(id));

  type PairStat = {
    ids: string[];
    together: number;
    gfTogether: number;
    gaTogether: number;
    expectedGf: number;
    expectedGa: number;
  };

  const pairStat = (ids: string[]): PairStat | null => {
    const [a, b] = ids;
    const together = history
      .get(a)!
      .filter((h) => h.a.gf !== null && sameSide(h.game, h.a.side, [b]));
    if (together.length < MIN_TOGETHER_SCORED) return null;
    const apart = (x: string, y: string) =>
      history.get(x)!.filter((h) => h.a.gf !== null && !sameSide(h.game, h.a.side, [y]));
    const aApart = apart(a, b);
    const bApart = apart(b, a);
    if (aApart.length < MIN_APART_SCORED || bApart.length < MIN_APART_SCORED) return null;
    return {
      ids,
      together: together.length,
      gfTogether: avg(together.map((h) => h.a.gf!)),
      gaTogether: avg(together.map((h) => h.a.ga!)),
      expectedGf: usual + (avg(aApart.map((h) => h.a.gf!)) - usual) + (avg(bApart.map((h) => h.a.gf!)) - usual),
      expectedGa: usual + (avg(aApart.map((h) => h.a.ga!)) - usual) + (avg(bApart.map((h) => h.a.ga!)) - usual),
    };
  };

  const used = new Set<string>();
  const fresh = (ids: string[]) => ids.every((id) => !used.has(id));
  const claim = (ids: string[]) => ids.forEach((id) => used.add(id));
  const insights: MatchInsight[] = [];

  const pairsBy = new Map<TeamSide, PairStat[]>();
  for (const team of ["darks", "whites"] as const) {
    pairsBy.set(
      team,
      combos(thisWeek[team], 2)
        .map(pairStat)
        .filter((p): p is PairStat => p !== null)
    );
  }

  // Alternate teams so one side can't use up the shortlist first.
  const attackLift = (p: PairStat) => p.gfTogether - p.expectedGf;
  const defenceLift = (p: PairStat) => p.expectedGa - p.gaTogether;
  for (const kind of ["attack", "defence"] as const) {
    for (const team of ["darks", "whites"] as const) {
      const lift = kind === "attack" ? attackLift : defenceLift;
      const best = [...pairsBy.get(team)!]
        .sort((x, y) => lift(y) - lift(x))
        .find((p) => fresh(p.ids) && lift(p) >= minGoalLift);
      if (!best) continue;
      claim(best.ids);
      insights.push(
        kind === "attack"
          ? {
              kind,
              team,
              title: `${joinNames(best.ids)} up front`,
              detail: `${teamName(team)} score ${round1(best.gfTogether)} with both on, ${round1(attackLift(best))} more than their records apart suggest (${best.together} games).`,
              check: { kind: "scored_above", team, baseline: round1(best.expectedGf) },
            }
          : {
              kind,
              team,
              title: `${joinNames(best.ids)} at the back`,
              detail: `${teamName(team)} concede ${round1(best.gaTogether)} with both on, ${round1(defenceLift(best))} fewer than their records apart suggest (${best.together} games).`,
              check: { kind: "conceded_below", team, baseline: round1(best.expectedGa) },
            }
      );
    }
  }

  // Trios: record together against each member's record without the trio.
  for (const team of ["darks", "whites"] as const) {
    const trio = combos(thisWeek[team], 3)
      .map((ids) => {
        const together = history.get(ids[0])!.filter((h) => sameSide(h.game, h.a.side, ids));
        if (together.length < MIN_TRIO_GAMES) return null;
        const wins = together.filter((h) => h.a.result > 0).length;
        const draws = together.filter((h) => h.a.result === 0).length;
        const apartRates = ids.map((id) => {
          const apart = history.get(id)!.filter((h) => !sameSide(h.game, h.a.side, ids));
          return smoothedRate(apart.filter((h) => h.a.result > 0).length, apart.length);
        });
        return {
          ids,
          games: together.length,
          wins,
          draws,
          lift: smoothedRate(wins, together.length) - avg(apartRates),
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null && t.lift >= TRIO_LIFT)
      .sort((x, y) => y.lift - x.lift || y.games - x.games)
      .find((t) => fresh(t.ids));
    if (!trio) continue;
    claim(trio.ids);
    insights.push({
      kind: "trio",
      team,
      title: joinNames(trio.ids),
      detail: `${trio.wins}W ${trio.draws}D ${trio.games - trio.wins - trio.draws}L as a trio, well above what each wins without the other two: ${teamPossessive(team)} best three-way partnership.`,
      check: { kind: "win", team },
    });
  }

  // A side with nothing standing out still gets an honest "closest" line.
  for (const team of ["darks", "whites"] as const) {
    if (insights.some((i) => i.team === team)) continue;
    const best = [...pairsBy.get(team)!]
      .filter((p) => fresh(p.ids))
      .map((p) => ({ p, attack: attackLift(p), defence: defenceLift(p) }))
      .sort((x, y) => Math.max(y.attack, y.defence) - Math.max(x.attack, x.defence))[0];
    if (!best || Math.max(best.attack, best.defence) <= 0) {
      continue;
    }
    claim(best.p.ids);
    const attacking = best.attack >= best.defence;
    insights.push({
      kind: "watch",
      team,
      title: joinNames(best.p.ids),
      detail: attacking
        ? `No standout partnerships on ${teamName(team)}. Closest: ${round1(best.attack)} more goals together than apart (${best.p.together} games).`
        : `No standout partnerships on ${teamName(team)}. Closest: ${round1(best.defence)} fewer conceded together than apart (${best.p.together} games).`,
      check: attacking
        ? { kind: "scored_above", team, baseline: round1(best.p.expectedGf) }
        : { kind: "conceded_below", team, baseline: round1(best.p.expectedGa) },
    });
  }

  // Rivalry: the most one-sided head-to-head among players not yet named.
  let rivalry: { a: string; b: string; aWins: number; bWins: number; meetings: number } | null = null;
  for (const a of thisWeek.darks) {
    for (const b of thisWeek.whites) {
      if (used.has(a) || used.has(b)) continue;
      let aWins = 0;
      let bWins = 0;
      let meetings = 0;
      for (const h of history.get(a)!) {
        const bOpposite = h.game[h.a.side === "darks" ? "whites" : "darks"].includes(b);
        if (!bOpposite) continue;
        meetings += 1;
        if (h.a.result > 0) aWins += 1;
        else if (h.a.result < 0) bWins += 1;
      }
      if (meetings < MIN_RIVALRY_MEETINGS) continue;
      if (!rivalry || Math.abs(aWins - bWins) > Math.abs(rivalry.aWins - rivalry.bWins)) {
        rivalry = { a, b, aWins, bWins, meetings };
      }
    }
  }
  if (rivalry && Math.abs(rivalry.aWins - rivalry.bWins) >= RIVALRY_GAP) {
    const aLeads = rivalry.aWins > rivalry.bWins;
    const leader = aLeads ? rivalry.a : rivalry.b;
    const trailer = aLeads ? rivalry.b : rivalry.a;
    insights.push({
      kind: "rivalry",
      team: "both",
      title: `${name(leader)} vs ${name(trailer)}`,
      detail: `${name(leader)}'s side has won ${aLeads ? rivalry.aWins : rivalry.bWins} of their ${rivalry.meetings} meetings.`,
      // rivalry.a is always from this week's Darks.
      check: { kind: "win", team: aLeads ? "darks" : "whites" },
    });
  }

  return insights;
};
