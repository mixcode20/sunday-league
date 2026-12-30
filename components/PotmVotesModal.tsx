"use client";

import { useMemo } from "react";
import useSWR from "swr";
import Modal from "@/components/Modal";
import { useOrganiserMode } from "@/components/OrganiserModeProvider";
import type { PotmVoterAudit, PotmVoterAuditEntry } from "@/lib/types";

const fetchVoters = ([url, pin]: [string, string]) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
  }).then(async (response) => {
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error ?? "Failed to load votes.");
    return body as PotmVoterAudit;
  });

type Group = { playerId: string; name: string; voters: PotmVoterAuditEntry[] };

function TeamChip({ team }: { team: "darks" | "whites" }) {
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[0.65rem] font-bold uppercase tracking-[0.04em] ${
        team === "darks"
          ? "bg-[var(--color-primary-dark)] text-white"
          : "border border-[var(--color-border)] bg-white text-[var(--color-text-secondary)]"
      }`}
    >
      {team === "darks" ? "D" : "W"}
    </span>
  );
}

// Organiser-only: every vote for a closed gameweek, grouped by who got it.
export default function PotmVotesModal({
  gameweekId,
  onClose,
}: {
  gameweekId: string;
  onClose: () => void;
}) {
  const { organiserPin } = useOrganiserMode();
  // Votes on a closed gameweek don't change: fetch once, no refetch on focus.
  const { data, error } = useSWR(
    organiserPin ? [`/api/gameweeks/${gameweekId}/potm/voters`, organiserPin] : null,
    fetchVoters,
    { revalidateOnFocus: false, revalidateIfStale: false }
  );

  const { groups, notVoted } = useMemo(() => {
    const byPlayer = new Map<string, Group>();
    const missing: PotmVoterAuditEntry[] = [];
    for (const voter of data?.voters ?? []) {
      if (!voter.votedPlayerId) {
        missing.push(voter);
        continue;
      }
      const group = byPlayer.get(voter.votedPlayerId) ?? {
        playerId: voter.votedPlayerId,
        name: voter.votedPlayerName ?? "Unknown player",
        voters: [],
      };
      group.voters.push(voter);
      byPlayer.set(voter.votedPlayerId, group);
    }
    return {
      groups: [...byPlayer.values()].sort(
        (a, b) => b.voters.length - a.voters.length || a.name.localeCompare(b.name)
      ),
      notVoted: missing,
    };
  }, [data]);

  return (
    <Modal isOpen title="Man of the Match votes" onClose={onClose} position="top" closeVariant="icon">
      {error ? (
        <p className="ui-banner ui-banner-danger">{(error as Error).message}</p>
      ) : !data ? (
        <div className="space-y-2">
          <div className="ui-skeleton h-16" />
          <div className="ui-skeleton h-16" />
        </div>
      ) : groups.length === 0 ? (
        <p className="text-sm text-[var(--color-text-secondary)]">Nobody voted.</p>
      ) : (
        <div className="space-y-2">
          {groups.map((group) => (
            <div
              key={group.playerId}
              className="rounded-[8px] border border-[var(--color-border)] bg-white px-3.5 py-3"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm font-semibold text-[var(--color-text)]">
                  {group.name}
                </span>
                <span className="shrink-0 text-xs font-semibold text-[var(--color-text-secondary)]">
                  {group.voters.length} vote{group.voters.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {group.voters.map((voter) => (
                  <li
                    key={voter.voterId}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--off-white-green)] py-0.5 pl-0.5 pr-2.5 text-xs font-medium text-[var(--color-text)]"
                  >
                    <TeamChip team={voter.voterTeam} />
                    {voter.voterName}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {data && notVoted.length > 0 ? (
        <p className="mt-4 text-xs text-[var(--color-text-secondary)]">
          <span className="font-semibold">Didn&apos;t vote ({notVoted.length}):</span>{" "}
          {notVoted.map((voter) => voter.voterName).join(", ")}
        </p>
      ) : null}
    </Modal>
  );
}
