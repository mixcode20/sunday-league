import type { GameweekPlayer, Team, Winner } from "@/lib/types";
import YouTag from "@/components/YouTag";
import { formatPlayerName } from "@/lib/utils";
import TrophyIcon from "@/components/TrophyIcon";
import PotmIcon from "@/components/PotmIcon";
import PotmVotesTrigger from "@/components/PotmVotesTrigger";

const TEAM_LIMITS: Record<Team, number> = {
  darks: 7,
  whites: 7,
  subs: 4,
};

export default function TeamsReadOnly({
  entries,
  winner,
  showCounts = true,
  potmPlaces,
  gameweekId,
}: {
  entries: GameweekPlayer[];
  winner?: Winner | null;
  showCounts?: boolean;
  /** Crowned POTM places by player id: gold crown for 1st, silver for 2nd. */
  potmPlaces?: Record<string, 1 | 2>;
  /** With it, organisers can tap the crowned player to see who voted for who. */
  gameweekId?: string;
}) {
  const grouped: Record<Team, GameweekPlayer[]> = {
    darks: [],
    whites: [],
    subs: [],
  };

  entries.forEach((entry) => {
    grouped[entry.team].push(entry);
  });

  (Object.keys(grouped) as Team[]).forEach((team) => {
    grouped[team] = [...grouped[team]].sort((a, b) => {
      const aPos = a.team_position ?? Number.MAX_SAFE_INTEGER;
      const bPos = b.team_position ?? Number.MAX_SAFE_INTEGER;
      if (aPos !== bPos) return aPos - bPos;
      return a.position - b.position;
    });
  });

  const teamsSelected = grouped.darks.length + grouped.whites.length > 0;

  const renderSlots = (team: Team, title: string, accent: string, isDark?: boolean) => (
    <div className={`relative rounded-[8px] border p-4 ${accent}`}>
      {winner === team ? (
        <div className="absolute right-4 top-[11px]" aria-label={`${title} winners`}>
          <TrophyIcon />
        </div>
      ) : null}
      <div className="flex min-h-[30px] items-start justify-between gap-3">
        <h3
          className={`pt-0.5 text-xs font-semibold uppercase tracking-[0.18em] ${
            isDark ? "text-white/80" : "text-[var(--color-text-secondary)]"
          }`}
        >
          {title}
        </h3>
        {showCounts ? (
          <span className={`pt-0.5 text-xs ${isDark ? "text-white/60" : "text-[var(--color-text-secondary)]"}`}>
            {grouped[team].length}/{TEAM_LIMITS[team]}
          </span>
        ) : (
          <span className="block h-7 w-7" aria-hidden="true" />
        )}
      </div>
      <div className="mt-3 space-y-3">
        {(() => {
          const limit = TEAM_LIMITS[team];
          const slots: Array<GameweekPlayer | null> = Array.from(
            { length: limit },
            () => null
          );
          const overflow: GameweekPlayer[] = [];
          grouped[team].forEach((entry) => {
            const slotPosition = entry.team_position;
            if (
              typeof slotPosition === "number" &&
              slotPosition >= 1 &&
              slotPosition <= limit &&
              !slots[slotPosition - 1]
            ) {
              slots[slotPosition - 1] = entry;
            } else {
              overflow.push(entry);
            }
          });
          let overflowIndex = 0;
          slots.forEach((entry, index) => {
            if (entry || overflowIndex >= overflow.length) return;
            slots[index] = overflow[overflowIndex];
            overflowIndex += 1;
          });
          return slots.map((entry, index) => {
            const className = `flex min-h-[52px] items-center rounded-[8px] border px-3 py-2 text-sm ${
              isDark
                ? "border-white/12 bg-white/8 text-white"
                : entry
                  ? "ui-slot-filled"
                  : "border-[var(--color-border)] bg-white text-[var(--color-text)]"
            }`;
            const content = (
              <>
              {entry ? (
                <span className={`font-medium ${isDark ? "text-white" : "text-[var(--color-text)]"}`}>
                  {formatPlayerName(entry.players)}
                  <YouTag playerId={entry.player_id} />
                </span>
              ) : null}
              {entry && potmPlaces?.[entry.player_id] ? (
                <PotmIcon
                  place={potmPlaces[entry.player_id]}
                  className="ml-auto h-[16px] w-[15px]"
                />
              ) : null}
              {entry ? null : (
                <span className={`text-xs ${isDark ? "text-white/55" : "text-[var(--color-text-secondary)]"}`}>
                  Pick
                </span>
              )}
              </>
            );
            return gameweekId && entry && potmPlaces?.[entry.player_id] ? (
              <PotmVotesTrigger key={`${team}-${index}`} gameweekId={gameweekId} className={className}>
                {content}
              </PotmVotesTrigger>
            ) : (
              <div key={`${team}-${index}`} className={className}>
                {content}
              </div>
            );
          });
        })()}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {!teamsSelected ? (
        <p className="ui-banner">
          Teams have not yet been selected for this gameweek.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-4">
        {renderSlots(
          "darks",
          "Darks",
          "border-[rgba(15,61,52,0.16)] bg-[var(--color-primary-dark)] text-white",
          true
        )}
        {renderSlots(
          "whites",
          "Whites",
          "border-[var(--color-border)] bg-[rgba(255,255,255,0.9)]"
        )}
      </div>
    </div>
  );
}
