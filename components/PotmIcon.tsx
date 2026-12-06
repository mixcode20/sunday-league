// Player of the Match crown-and-player icon. Gold for 1st, silver for 2nd.
const PLACE_COLOUR: Record<1 | 2, string> = {
  1: "var(--color-rank-gold)",
  // Brighter than the rank-silver text colour so it reads on the dark card.
  2: "#b9c3cf",
};

const CROWN = "M131,60 L122,20 L159,40 L190,12 L221,40 L258,20 L249,60 Q190,38 131,60 Z";

export default function PotmIcon({
  place,
  className = "h-[14px] w-[17px]",
}: {
  place: 1 | 2;
  className?: string;
}) {
  const label = place === 1 ? "Player of the Match" : "Player of the Match runner-up";
  // Unique mask ids per place so several icons on one page don't clash.
  const id = `potm-${place}`;
  return (
    <svg
      viewBox="60 8 260 296"
      className={`inline-block shrink-0 align-[-2px] ${className}`}
      style={{ color: PLACE_COLOUR[place] }}
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      <defs>
        <mask id={`${id}-head`}>
          <rect x="0" y="0" width="380" height="320" fill="#fff" />
          <path d={CROWN} fill="#000" stroke="#000" strokeWidth="12" strokeLinejoin="round" />
        </mask>
        <mask id={`${id}-cuts`}>
          <rect x="0" y="0" width="380" height="320" fill="#fff" />
          <path
            d="M150,204 C158,226 172,234 190,234 C208,234 222,226 230,204"
            fill="none"
            stroke="#000"
            strokeWidth="11"
            strokeLinecap="round"
          />
          <path d="M111,268 L106,300 L116,300 Z" fill="#000" />
          <path d="M269,268 L264,300 L274,300 Z" fill="#000" />
        </mask>
      </defs>
      <path
        mask={`url(#${id}-head)`}
        fill="currentColor"
        d="M190,28 C224,28 246,54 246,92 C246,114 242,131 234,146 C223,166 207,176 190,176 C173,176 157,166 146,146 C138,131 134,114 134,92 C134,54 156,28 190,28 Z"
      />
      <path d={CROWN} fill="currentColor" strokeLinejoin="round" />
      <path
        mask={`url(#${id}-cuts)`}
        fill="currentColor"
        d="M68,292 V262 C68,240 84,228 104,221 L170,201 V166 H210 V201 L276,221 C296,228 312,240 312,262 V292 Z"
      />
    </svg>
  );
}
