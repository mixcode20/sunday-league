import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPlayerName } from "@/lib/utils";
import { buildInsights, type InsightGame } from "@/lib/predictionInsights";
import { buildPositions, type PlayerPositions } from "@/lib/positionInsights";
import type { Position } from "@/lib/positions";
import type { MatchPrediction, TeamChemistry, TeamSide } from "@/lib/types";

// Pre-match prediction from teammate combinations, not league position.
//
// 1. Player ratings: how much each player moves a team's goal margin, given
//    who they played with and against (ridge regression on past margins;
//    the "adjusted plus-minus" used in team sports). This is how teammate
//    combinations enter the model.
// 2. Honesty check: every past game is re-predicted from all the others
//    (leave-one-out). Those out-of-sample calls calibrate how far the win
//    chance may move from 50/50. If the ratings have never beaten a coin
//    flip, the calibrated chance stays at ~50/50 whatever they say on paper,
//    which here means the organiser picked well-balanced sides.
// 3. Only games played BEFORE the target count, so a result page shows a
//    genuine pre-match call, never one that already knew the score.

const MIN_PRIOR_GAMES = 10;
const MIN_PER_SIDE = 4;
const RIDGE_LAMBDA = 0.5;
const DUO_MIN_GAMES = 3;

type LockedGame = {
  id: string;
  game_date: string;
  darks_score: number | null;
  whites_score: number | null;
  winner: "darks" | "whites" | "draw" | null;
};

type Game = InsightGame;

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

const marginOf = (game: LockedGame) => {
  if (game.darks_score !== null && game.whites_score !== null) {
    return game.darks_score - game.whites_score;
  }
  // Result-only games: a one-goal margin in the winner's favour.
  return game.winner === "darks" ? 1 : game.winner === "whites" ? -1 : 0;
};

// Gaussian elimination; the systems are ~60x60, so this is instant.
const solve = (matrix: number[][], rhs: number[]) => {
  const n = rhs.length;
  const m = matrix.map((row, i) => [...row, rhs[i]]);
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) {
      if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    }
    [m[c], m[pivot]] = [m[pivot], m[c]];
    const pv = m[c][c];
    for (let r = 0; r < n; r += 1) {
      if (r === c || m[r][c] === 0) continue;
      const f = m[r][c] / pv;
      for (let k = c; k <= n; k += 1) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
};

const fitRatings = (games: Game[], index: Map<string, number>) => {
  const size = index.size;
  const xtx = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const xty = new Array<number>(size).fill(0);
  for (const game of games) {
    const row = new Map<number, number>();
    for (const id of game.darks) {
      const i = index.get(id)!;
      row.set(i, (row.get(i) ?? 0) + 1 / game.darks.length);
    }
    for (const id of game.whites) {
      const i = index.get(id)!;
      row.set(i, (row.get(i) ?? 0) - 1 / game.whites.length);
    }
    for (const [i, vi] of row) {
      xty[i] += vi * game.margin;
      for (const [j, vj] of row) xtx[i][j] += vi * vj;
    }
  }
  for (let i = 0; i < size; i += 1) xtx[i][i] += RIDGE_LAMBDA;
  return solve(xtx, xty);
};

const sideScore = (
  ratings: number[],
  index: Map<string, number>,
  darks: string[],
  whites: string[]
) =>
  mean(darks.map((id) => ratings[index.get(id)!] ?? 0)) -
  mean(whites.map((id) => ratings[index.get(id)!] ?? 0));

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

// Fair odds (no bookmaker margin) from a probability.
const FRACTIONS: [number, number][] = [
  [1, 5], [1, 4], [1, 3], [2, 5], [1, 2], [4, 7], [8, 13], [4, 6], [8, 11], [4, 5], [5, 6],
  [10, 11], [1, 1], [11, 10], [6, 5], [5, 4], [11, 8], [6, 4], [13, 8], [7, 4], [2, 1],
  [9, 4], [5, 2], [3, 1], [7, 2], [4, 1], [5, 1], [6, 1], [8, 1], [10, 1], [12, 1],
  [14, 1], [16, 1], [20, 1], [25, 1], [33, 1], [50, 1],
];
const toOdds = (probability: number) => {
  const p = Math.min(Math.max(probability, 0.01), 0.99);
  const decimal = 1 / p;
  const target = decimal - 1;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) {
    if (Math.abs(f[0] / f[1] - target) < Math.abs(best[0] / best[1] - target)) best = f;
  }
  return {
    decimal: Math.round(decimal * 100) / 100,
    fractional: best[0] === best[1] ? "Evens" : `${best[0]}/${best[1]}`,
  };
};

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const chemistryFor = (
  side: string[],
  record: Map<string, [number, number, number]>,
  names: Map<string, string>
): TeamChemistry => {
  const pairs: { a: string; b: string; rec: [number, number, number] }[] = [];
  for (let i = 0; i < side.length; i += 1) {
    for (let j = i + 1; j < side.length; j += 1) {
      pairs.push({
        a: side[i],
        b: side[j],
        rec: record.get(pairKey(side[i], side[j])) ?? [0, 0, 0],
      });
    }
  }
  const played = pairs.filter((p) => p.rec[0] + p.rec[1] + p.rec[2] > 0);
  const pairGames = played.reduce((sum, p) => sum + p.rec[0] + p.rec[1] + p.rec[2], 0);
  const pairWins = played.reduce((sum, p) => sum + p.rec[0], 0);
  const qualified = played
    .filter((p) => p.rec[0] + p.rec[1] + p.rec[2] >= DUO_MIN_GAMES)
    .map((p) => ({ ...p, games: p.rec[0] + p.rec[1] + p.rec[2] }));
  // Smoothed win rate, (wins + 2) / (games + 4): 9 wins in 12 outranks 4 in 5.
  const rate = (p: (typeof qualified)[number]) => (p.rec[0] + 2) / (p.games + 4);
  const byWinRate = (dir: 1 | -1) => (x: (typeof qualified)[number], y: (typeof qualified)[number]) =>
    dir * (rate(y) - rate(x)) || y.games - x.games;
  const toDuo = (p: (typeof qualified)[number] | undefined) =>
    p
      ? {
          a: names.get(p.a) ?? "?",
          b: names.get(p.b) ?? "?",
          w: p.rec[0],
          d: p.rec[1],
          l: p.rec[2],
        }
      : null;
  const best = [...qualified].sort(byWinRate(1))[0];
  const shakiest = [...qualified].sort(byWinRate(-1)).find((p) => p !== best);
  return {
    pairs: pairs.length,
    newPairs: pairs.length - played.length,
    pairGames,
    pairWinRate: pairGames > 0 ? pairWins / pairGames : null,
    bestDuo: toDuo(best),
    shakiestDuo: shakiest && shakiest.rec[0] / shakiest.games < 0.5 ? toDuo(shakiest) : null,
  };
};

export const predictGameweek = async (
  supabase: SupabaseClient,
  gameweekId: string
): Promise<MatchPrediction | null> => {
  const { data: target } = await supabase
    .from("gameweeks")
    .select("id, game_date")
    .eq("id", gameweekId)
    .maybeSingle();
  if (!target) return null;

  const { data: locked } = await supabase
    .from("gameweeks")
    .select("id, game_date, darks_score, whites_score, winner")
    .eq("status", "locked")
    .lt("game_date", target.game_date);
  const priorGames = (locked ?? []) as LockedGame[];
  if (priorGames.length < MIN_PRIOR_GAMES) return null;

  const ids = [gameweekId, ...priorGames.map((g) => g.id)];
  const [{ data: entries }, { data: players }] = await Promise.all([
    supabase
      .from("gameweek_players")
      .select("gameweek_id, player_id, team")
      .in("gameweek_id", ids)
      .neq("team", "subs"),
    supabase
      .from("players")
      .select("id, first_name, last_name, primary_position, secondary_position"),
  ]);

  const teams = new Map<string, Record<TeamSide, string[]>>();
  for (const e of entries ?? []) {
    const t = teams.get(e.gameweek_id) ?? { darks: [], whites: [] };
    t[e.team as TeamSide].push(e.player_id);
    teams.set(e.gameweek_id, t);
  }
  const thisWeek = teams.get(gameweekId);
  if (!thisWeek || thisWeek.darks.length < MIN_PER_SIDE || thisWeek.whites.length < MIN_PER_SIDE) {
    return null;
  }

  const games: Game[] = [];
  for (const g of priorGames) {
    const t = teams.get(g.id);
    if (!t || t.darks.length === 0 || t.whites.length === 0) continue;
    games.push({
      darks: t.darks,
      whites: t.whites,
      margin: marginOf(g),
      goals:
        g.darks_score !== null && g.whites_score !== null
          ? { darks: g.darks_score, whites: g.whites_score }
          : null,
    });
  }
  if (games.length < MIN_PRIOR_GAMES) return null;

  const index = new Map<string, number>();
  for (const g of games) for (const id of [...g.darks, ...g.whites]) {
    if (!index.has(id)) index.set(id, index.size);
  }
  for (const id of [...thisWeek.darks, ...thisWeek.whites]) {
    if (!index.has(id)) index.set(id, index.size);
  }

  // Out-of-sample calls for every decisive past game.
  const outOfSample: { score: number; darksWon: boolean }[] = [];
  games.forEach((game, i) => {
    if (game.margin === 0) return;
    const ratings = fitRatings([...games.slice(0, i), ...games.slice(i + 1)], index);
    outOfSample.push({
      score: sideScore(ratings, index, game.darks, game.whites),
      darksWon: game.margin > 0,
    });
  });
  const correct = outOfSample.filter((o) => o.score > 0 === o.darksWon).length;

  // How strongly the ratings may move the win chance: the steepness that
  // best explains those out-of-sample results. 0 = no proven signal.
  let steepness = 0;
  let bestLogLik = -Infinity;
  for (let k = 0; k <= 100; k += 1) {
    const s = k / 100;
    const logLik = outOfSample.reduce((sum, o) => {
      const p = Math.min(Math.max(logistic(s * o.score), 1e-6), 1 - 1e-6);
      return sum + Math.log(o.darksWon ? p : 1 - p);
    }, 0);
    if (logLik > bestLogLik + 1e-9) {
      bestLogLik = logLik;
      steepness = s;
    }
  }

  const ratings = fitRatings(games, index);
  const score = sideScore(ratings, index, thisWeek.darks, thisWeek.whites);
  const draws = games.filter((g) => g.margin === 0).length;
  const drawChance = (draws + 1) / (games.length + 2);
  const darksChance = (1 - drawChance) * logistic(steepness * score);
  const whitesChance = 1 - drawChance - darksChance;

  // Within 10 points of an even split is too close to call.
  const decisive = darksChance + whitesChance;
  const edge = Math.abs(darksChance - whitesChance) / decisive;
  const favourite: TeamSide | null =
    edge < 0.2 ? null : darksChance > whitesChance ? "darks" : "whites";
  const verdict = edge < 0.2 ? "too_close" : edge < 0.4 ? "slight_edge" : "favoured";

  const record = new Map<string, [number, number, number]>();
  for (const g of games) {
    for (const [side, sign] of [
      [g.darks, 1],
      [g.whites, -1],
    ] as const) {
      const outcome = g.margin * sign > 0 ? 0 : g.margin === 0 ? 1 : 2;
      for (let i = 0; i < side.length; i += 1) {
        for (let j = i + 1; j < side.length; j += 1) {
          const key = pairKey(side[i], side[j]);
          const rec = record.get(key) ?? [0, 0, 0];
          rec[outcome] += 1;
          record.set(key, rec);
        }
      }
    }
  }
  const names = new Map(
    (players ?? []).map((p) => [p.id as string, formatPlayerName(p)])
  );
  const positions: PlayerPositions = new Map(
    (players ?? []).map((p) => [
      p.id as string,
      {
        primary: (p.primary_position as Position | null) ?? null,
        secondary: (p.secondary_position as Position | null) ?? null,
      },
    ])
  );

  return {
    gameweekId,
    basedOnGames: games.length,
    backtest: { correct, total: outOfSample.length },
    chances: { darks: darksChance, whites: whitesChance, draw: drawChance },
    odds: { darks: toOdds(darksChance), whites: toOdds(whitesChance), draw: toOdds(drawChance) },
    onPaper: {
      team: Math.abs(score) < 0.25 ? null : score > 0 ? "darks" : "whites",
      goals: Math.round(Math.abs(score) * 10) / 10,
    },
    verdict,
    favourite,
    chemistry: {
      darks: chemistryFor(thisWeek.darks, record, names),
      whites: chemistryFor(thisWeek.whites, record, names),
    },
    insights: buildInsights(games, thisWeek, names),
    positions: buildPositions(games, thisWeek, positions),
  };
};
