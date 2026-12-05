// The tick-in-a-circle used for multi-select player lists, matching the
// green tick on a filled sign-up slot. A checkbox, not a radio: unchecked is
// an empty ring, checked is a filled circle with a tick.
export default function SelectCheck({
  checked,
  className = "h-6 w-6",
}: {
  checked: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`${className} inline-flex shrink-0 items-center justify-center rounded-full border transition-colors ${
        checked
          ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
          : "border-[var(--color-border-strong)] bg-white text-transparent"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-[55%] w-[55%]"
      >
        <path d="m7 12.5 3.1 3.1L17 8.8" />
      </svg>
    </span>
  );
}
