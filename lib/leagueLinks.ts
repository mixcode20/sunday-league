// "See my game stats" opens a player's drawer on /league. The ?player= param
// covers arriving from another page; this event covers being on that exact
// URL already, where navigating to it again changes nothing.
export const OPEN_PLAYER_DRAWER_EVENT = "league:open-player";

export const leaguePlayerHref = (playerId: string) => `/league?player=${playerId}`;
