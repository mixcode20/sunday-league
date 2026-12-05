"use client";

import { useState } from "react";
import useSWR from "swr";
import MatchPreview from "@/components/MatchPreview";
import { fetcher } from "@/lib/swr";
import type { MatchPrediction } from "@/lib/types";

const pct = (value: number) => `${Math.round(value * 100)}%`;

// "Pre-match prediction": a footer drawer on the Teams page: a slim bar with the headline numbers,
// tapping up into the full preview. Only rendered once both sides are picked
// for a game that hasn't been played.
export default function MatchPreviewDrawer({
  gameweekId,
  teamsKey,
}: {
  gameweekId: string;
  /** Changes whenever the picked sides change, so the prediction refetches. */
  teamsKey: string;
}) {
  const [open, setOpen] = useState(false);
  const { data } = useSWR<{ prediction: MatchPrediction | null }>(
    `/api/gameweeks/${gameweekId}/prediction?teams=${teamsKey}`,
    fetcher,
    { keepPreviousData: true, revalidateOnFocus: false }
  );
  const prediction = data?.prediction ?? null;
  if (!prediction) return null;

  const headline =
    prediction.verdict === "too_close"
      ? "Too close to call"
      : `${prediction.favourite === "darks" ? "Darks" : "Whites"} ${
          prediction.verdict === "favoured" ? "favoured" : "slight edge"
        }`;

  return (
    <>
      {/* Keeps the last of the page clear of the bar. */}
      <div className="h-20" aria-hidden="true" />

      <div
        className={`fixed inset-0 z-40 bg-[rgba(15,30,28,0.35)] transition-opacity duration-300 ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-md overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-white shadow-[0_-8px_30px_rgba(15,61,52,0.14)]">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="flex w-full items-center gap-3 px-4 py-3 text-left"
            aria-expanded={open}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                Pre-match prediction
              </span>
              <span className="block truncate text-sm font-semibold text-[var(--color-text)]">
                {headline}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs font-semibold tabular-nums text-[var(--color-text)]">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2.5 w-2.5 rounded-[3px] bg-[var(--color-primary-dark)]"
                  aria-hidden="true"
                />
                <span className="sr-only">Darks</span>
                {pct(prediction.chances.darks)}
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2.5 w-2.5 rounded-[3px] border border-[rgba(15,61,52,0.3)] bg-white"
                  aria-hidden="true"
                />
                <span className="sr-only">Whites</span>
                {pct(prediction.chances.whites)}
              </span>
            </span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`h-4 w-4 shrink-0 text-[var(--color-text-secondary)] transition-transform duration-300 ${
                open ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            >
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>

          {/* Grid rows 0fr <-> 1fr so the sheet eases open to its real height. */}
          <div
            className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
              open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="max-h-[70dvh] overflow-y-auto border-t border-[var(--color-border)] px-4 pb-4 pt-4">
                <MatchPreview prediction={prediction} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
