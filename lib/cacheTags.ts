/** Invalidated whenever a gameweek is locked or deleted, which are the only
 *  mutations that can change a player's historical stats. */
export const PLAYER_STATS_TAG = "player-stats";

/** Invalidated when a player saves their positions: predictions (and so
 *  post-match reports) read them. */
export const PLAYER_POSITIONS_TAG = "player-positions";
