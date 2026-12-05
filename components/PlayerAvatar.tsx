/* eslint-disable @next/next/no-img-element -- 256px avatars from Supabase
   Storage; next/image would need remotePatterns and adds nothing at this size. */

type PlayerAvatarProps = {
  player: { first_name?: string; last_name?: string; avatar_url?: string | null } | null;
  className?: string;
  /** Fallback when there is no photo: initials (default) or nothing. */
  fallback?: "initials" | "none";
};

const initialsFor = (player: PlayerAvatarProps["player"]) => {
  const first = player?.first_name?.trim()?.[0] ?? "";
  const last = player?.last_name?.trim()?.[0] ?? "";
  return `${first}${last}`.toUpperCase() || "?";
};

export default function PlayerAvatar({
  player,
  className = "h-7 w-7",
  fallback = "initials",
}: PlayerAvatarProps) {
  if (player?.avatar_url) {
    return (
      <img
        src={player.avatar_url}
        alt=""
        className={`${className} shrink-0 rounded-full object-cover`}
        loading="lazy"
        decoding="async"
      />
    );
  }
  if (fallback === "none") return null;
  if (!player) {
    return (
      <span
        className={`${className} inline-flex shrink-0 items-center justify-center rounded-full bg-[rgba(15,61,52,0.08)] text-[var(--color-text-secondary)]`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-1/2 w-1/2">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="3.5" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={`${className} inline-flex shrink-0 items-center justify-center rounded-full bg-[rgba(31,122,99,0.12)] text-[11px] font-bold text-[var(--color-primary-dark)]`}
      aria-hidden="true"
    >
      {initialsFor(player)}
    </span>
  );
}
