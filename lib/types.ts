import type { GameFormat } from "@/lib/slots";
import type { Position } from "@/lib/positions";

export type GameweekStatus = "open" | "locked";
export type Team = "darks" | "whites" | "subs";
export type ResultMode = "score" | "result";
export type Winner = "darks" | "whites" | "draw";
export type LeagueSortDirection = "asc" | "desc";

export type Player = {
  id: string;
  first_name: string;
  last_name: string;
  archived: boolean;
  avatar_url?: string | null;
  games_played?: number;
  last_game_date?: string | null;
};

export type Gameweek = {
  id: string;
  game_date: string;
  game_time: string;
  location: string;
  payment_link?: string | null;
  format?: GameFormat | null;
  status: GameweekStatus;
  darks_score: number | null;
  whites_score: number | null;
  result_mode: ResultMode | null;
  winner: Winner | null;
  locked_at: string | null;
};

export type GameweekPlayer = {
  id: string;
  gameweek_id: string;
  player_id: string;
  team: Team;
  position: number;
  team_position?: number | null;
  remove_requested: boolean;
  created_at?: string;
  players: Player;
};

/** The table's figures, over one window of gameweeks. */
export type LeagueWindowStats = {
  gp: number;
  gamesWithScore: number;
  w: number;
  d: number;
  l: number;
  ppg: number;
  winPct: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
};

export type LeagueStatRow = {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string | null;
  archived: boolean;
  gp: number;
  gamesWithScore: number;
  w: number;
  d: number;
  l: number;
  ppg: number;
  winPct: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  /** Games played / resolved gameweeks since their first game, 0-100. */
  attendancePct: number;
  /** Same, over the last 8 resolved gameweeks (or since their first, if fewer). */
  attendanceLast8Pct: number;
  /** Resolved gameweeks since they last played; 0 = played the latest one. */
  gamesSinceLast: number;
  /** Date of their most recent counted game. */
  lastPlayedDate: string | null;
  /** Games played in the last 8 resolved gameweeks. */
  gamesLast8: number;
  /** Active = played in one of the last ACTIVE_WINDOW resolved gameweeks. */
  status: "active" | "inactive";
  /** Same figures over the last 8 resolved gameweeks. */
  last8: LeagueWindowStats;
};

export type LeagueTeamRecord = {
  darksWins: number;
  whitesWins: number;
  draws: number;
  games: number;
};

export type PlayerFormEntry = {
  result: "w" | "l" | "d";
  team: "darks" | "whites";
  gameweekId: string;
  gameDate: string;
  darksScore: number | null;
  whitesScore: number | null;
};

export type PlayerTeammate = {
  id: string;
  name: string;
  gp: number;
  winRate: number;
};

export type PlayerOpponent = {
  id: string;
  name: string;
  gp: number;
  losses: number;
  winRate: number;
};

export type PotmEligiblePlayer = {
  id: string;
  name: string;
  team: "darks" | "whites";
};

export type PotmTallyEntry = {
  playerId: string;
  name: string;
  votes: number;
  darksVotes: number;
  whitesVotes: number;
};

export type PotmVoterAuditEntry = {
  voterId: string;
  voterName: string;
  voterTeam: "darks" | "whites";
  votedPlayerId: string | null;
  votedPlayerName: string | null;
};

export type PotmVoterAudit = {
  voters: PotmVoterAuditEntry[];
};

export type PotmOverview = {
  eligiblePlayers: PotmEligiblePlayer[];
  votedVoterIds: string[];
  hasVoted: boolean;
  votedForId: string | null;
  tally: PotmTallyEntry[];
  totalVotes: number;
};

export type PlayerStreak = { result: "w" | "l" | "d"; count: number };

export type PlayerScoreline = {
  gameweekId: string;
  gameDate: string;
  goalsFor: number;
  goalsAgainst: number;
};

export type PlayerStats = {
  form: PlayerFormEntry[];
  teamPicks: { darks: number; whites: number };
  ppgTrend: number[];
  ppg: number;
  gamesPlayed: number;
  lastPlayedDate: string | null;
  record: { w: number; d: number; l: number };
  currentStreak: PlayerStreak | null;
  longestUnbeaten: number;
  last5Ppg: number | null;
  biggestWin: PlayerScoreline | null;
  heaviestDefeat: PlayerScoreline | null;
  eligibleGameweeks: number;
  appearanceRate: number | null;
  goalsFor: number;
  goalsAgainst: number;
  avgGdPerGame: number;
  avgGoalsPerGame: number;
  avgConcededPerGame: number;
  darkWinRate: number | null;
  whitesWinRate: number | null;
  bestTeammates: PlayerTeammate[];
  toughestOpponent: PlayerOpponent | null;
};

export type LeagueOverview = {
  rows: LeagueStatRow[];
  playersCount: number;
  teamRecord: LeagueTeamRecord;
};

export type ResultsOverview = {
  currentGameweek: Gameweek | null;
  entries: GameweekPlayer[];
  olderId: string | null;
  newerId: string | null;
  votingClosed: boolean;
  /** Crowned POTM places (1 gold, 2 silver) by player id, once voting closes. */
  potmPlaces: Record<string, 1 | 2>;
};

export type GameOverview = {
  openGameweek: Gameweek | null;
  gameweek: Gameweek | null;
  players: Player[];
  entries: GameweekPlayer[];
};

export type TeamsOverview = {
  gameweek: Gameweek | null;
  entries: GameweekPlayer[];
  players: Player[];
};

export type GameLive = {
  openGameweek: Gameweek | null;
  gameweek: Gameweek | null;
  entries: GameweekPlayer[];
};

// The current phone sign-in, as /api/auth/me reports it. The full number never
// reaches the browser.
export type MePlayer = {
  id: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  primary_position: Position | null;
  secondary_position: Position | null;
};

export type MeResponse = {
  verified: boolean;
  player: MePlayer | null;
};

// Pre-match prediction for a gameweek (lib/prediction.ts).
export type TeamSide = "darks" | "whites";

export type PredictionDuo = { a: string; b: string; w: number; d: number; l: number };

export type TeamChemistry = {
  pairs: number;
  newPairs: number;
  pairGames: number;
  pairWinRate: number | null;
  bestDuo: PredictionDuo | null;
  shakiestDuo: PredictionDuo | null;
};

export type PredictionOdds = { decimal: number; fractional: string };

export type MatchPrediction = {
  gameweekId: string;
  basedOnGames: number;
  /** Past games re-predicted without themselves: how often the call was right. */
  backtest: { correct: number; total: number };
  /** Calibrated chances, summing to 1. */
  chances: { darks: number; whites: number; draw: number };
  odds: { darks: PredictionOdds; whites: PredictionOdds; draw: PredictionOdds };
  /** What the raw ratings say before calibration; null team = level. */
  onPaper: { team: TeamSide | null; goals: number };
  verdict: "too_close" | "slight_edge" | "favoured";
  favourite: TeamSide | null;
  chemistry: Record<TeamSide, TeamChemistry>;
  /** Standout combinations to watch (lib/predictionInsights.ts). */
  insights: MatchInsight[];
  /** Line-ups by declared position (lib/positionInsights.ts). */
  positions: MatchPositions;
};

export type PositionShape = {
  size: number;
  /** Players with a primary position set. */
  declared: number;
  primary: Record<Position, number>;
  /** Players who list it as primary or secondary. */
  cover: Record<Position, number>;
};

export type PositionTrends = {
  /** Average goals conceded by sides with / without anyone who defends. */
  defence: { withDefender: number; withoutDefender: number; teamGames: number } | null;
  /** Games with an attacker edge: how often that side outscored the other. */
  attack: { games: number; hits: number } | null;
  /** Games with a midfield edge: how often that side won. */
  middle: { games: number; hits: number } | null;
};

export type MatchPositions = {
  sides: Record<TeamSide, PositionShape>;
  trends: PositionTrends;
};

export type MatchInsight = {
  kind: "attack" | "defence" | "trio" | "rivalry" | "watch";
  team: TeamSide | "both";
  title: string;
  detail: string;
  /** What to check after the game, for the post-match report. */
  check: InsightCheck;
};

export type InsightCheck =
  | { kind: "scored_above"; team: TeamSide; baseline: number }
  | { kind: "conceded_below"; team: TeamSide; baseline: number }
  | { kind: "win"; team: TeamSide };
