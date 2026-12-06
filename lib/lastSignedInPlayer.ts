// The player this browser last signed in as, so the "Which player are you?"
// list can put them at the top. Just a player id: no phone, no session.
const KEY = "footy:last-player";

export const readLastSignedInPlayer = (): string | null => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const rememberLastSignedInPlayer = (playerId: string) => {
  try {
    window.localStorage.setItem(KEY, playerId);
  } catch {
    // Private mode or storage full: nothing to remember, nothing breaks.
  }
};
