"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { useOrganiserMode } from "@/components/OrganiserModeProvider";

// The popup (and its fetch) only loads when an organiser taps the winner.
const PotmVotesModal = dynamic(() => import("@/components/PotmVotesModal"), { ssr: false });

// Wraps the crowned Man of the Match's slot. For everyone else it's the plain
// slot; in organiser mode it becomes a button that opens who voted for who.
export default function PotmVotesTrigger({
  gameweekId,
  className,
  children,
}: {
  gameweekId: string;
  className: string;
  children: ReactNode;
}) {
  const { isUnlocked } = useOrganiserMode();
  const [open, setOpen] = useState(false);

  if (!isUnlocked) return <div className={className}>{children}</div>;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${className} w-full text-left`}
        aria-label="See who voted for who"
      >
        {children}
      </button>
      {open ? <PotmVotesModal gameweekId={gameweekId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
