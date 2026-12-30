"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { readLastSignedInPlayer } from "@/lib/lastSignedInPlayer";
import Modal from "@/components/Modal";
import PlayerAvatar from "@/components/PlayerAvatar";
import SelfieCamera from "@/components/SelfieCamera";
import { prepareAvatar } from "@/lib/avatarImage";
import {
  DEFAULT_COUNTRY_CODE,
  checkPhone,
  formatPhoneForDisplay,
  phoneErrorMessage,
} from "@/lib/auth/phone";
import { fetcher } from "@/lib/swr";
import { POSITIONS, type Position } from "@/lib/positions";
import { OPEN_PLAYER_DRAWER_EVENT, leaguePlayerHref } from "@/lib/leagueLinks";
import { formatPlayerName, formatShortGameweekDate, getWeeksSince } from "@/lib/utils";
import type { GameLive, MePlayer, MeResponse, PlayerStats } from "@/lib/types";

export type SheetMode = "sign-in" | "account";

// Name first, then prove it: picking your name is friendlier than opening on
// "enter your phone number".
type Step =
  | "pick"
  | "create"
  | "phone"
  | "code"
  | "photo"
  | "account"
  | "edit"
  | "delete";

type ListedPlayer = {
  id: string;
  first_name: string;
  last_name: string;
  games_played: number;
  last_game_date: string | null;
  claimed: boolean;
};

type Intent =
  | { playerId: string; name: string; claimed?: boolean }
  | { firstName: string; lastName: string; name: string };

type PlayerAuthSheetProps = {
  mode: SheetMode;
  reason?: string;
  /** Limit the name list to these players, e.g. this game's line-up for a vote. */
  onlyPlayerIds?: string[];
  me: MeResponse | undefined;
  onMeChange: (me: MeResponse) => void;
  onClose: () => void;
  onDone: (player: MePlayer | null) => void;
};

const postJson = async (url: string, body: unknown) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
};

const initialStep = (mode: SheetMode, me: MeResponse | undefined): Step => {
  if (me?.player) return mode === "account" ? "account" : "photo";
  return "pick";
};

const intentBody = (intent: Intent) =>
  "playerId" in intent
    ? { playerId: intent.playerId }
    : { firstName: intent.firstName, lastName: intent.lastName };

const normaliseName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

const lastPlayedLabel = (stats: PlayerStats | undefined) => {
  if (!stats) return null;
  if (!stats.lastPlayedDate) return "No games played yet";
  const since = getWeeksSince(stats.lastPlayedDate);
  if (!since) return null;
  if (since.weeks <= 1) return "You last played last week";
  return `You last played ${since.weeks} weeks ago`;
};

export default function PlayerAuthSheet({
  mode,
  reason,
  onlyPlayerIds,
  me,
  onMeChange,
  onClose,
  onDone,
}: PlayerAuthSheetProps) {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const [step, setStep] = useState<Step>(() => initialStep(mode, me));
  const [intent, setIntent] = useState<Intent | null>(null);
  const [phone, setPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFromAccount, setPhotoFromAccount] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoSource, setPhotoSource] = useState<"camera" | "library">("camera");
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [deleteCode, setDeleteCode] = useState("");
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);

  const player = me?.player ?? null;

  // Profile lines come from the same cached stats the league drawer uses.
  const { data: stats } = useSWR<PlayerStats>(
    (step === "account" || step === "delete") && player
      ? `/api/players/${player.id}/stats`
      : null,
    fetcher
  );

  // Fetched when the name list is on screen; revalidated after a failed claim
  // because someone else may have just claimed a name.
  const {
    data: listedData,
    error: listedError,
    mutate: reloadListed,
  } = useSWR<{ players: ListedPlayer[] }>(
    step === "pick" || step === "create" ? "/api/auth/claimable" : null,
    fetcher,
    { revalidateOnFocus: false }
  );
  // This week's game, shared with the join page's cache, so the profile can
  // offer "Join" when you're not on the sheet yet.
  const { data: live, mutate: refreshLive } = useSWR<GameLive>(
    step === "account" && player ? "/api/game/overview" : null,
    fetcher
  );
  const openGame = live?.openGameweek ?? null;
  const myGameEntry =
    openGame && player ? live?.entries.find((entry) => entry.player_id === player.id) : undefined;
  const [joinedSlot, setJoinedSlot] = useState<number | null>(null);

  // The lowest free slot: main slots are 1..capacity, so they fill before
  // subs, and a gap left by someone dropping out gets filled first.
  const nextFreePosition = (game: GameLive) => {
    const taken = new Set(game.entries.map((entry) => entry.position));
    let position = 1;
    while (taken.has(position)) position += 1;
    return position;
  };

  const joinThisWeek = async () => {
    if (!player || !openGame) return;
    setBusy(true);
    setError("");
    try {
      // One retry: someone may grab the same slot in the same second.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const current = attempt === 0 && live ? live : await refreshLive();
        if (!current?.openGameweek) return;
        const position = nextFreePosition(current);
        const { ok, data } = await postJson(
          `/api/gameweeks/${current.openGameweek.id}/slots/claim`,
          { player_id: player.id, position }
        );
        if (ok) {
          setJoinedSlot(position);
          void refreshLive();
          router.refresh();
          return;
        }
        if (data?.code === "player_already_signed_up") {
          void refreshLive();
          return;
        }
        if (data?.code !== "slot_taken") {
          setError(data?.message ?? data?.error ?? "Could not join.");
          return;
        }
      }
      setError("That spot just went. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const listed = useMemo<ListedPlayer[] | null>(
    () => listedData?.players ?? (listedError ? [] : null),
    [listedData, listedError]
  );

  const goTo = (next: Step) => {
    setError("");
    setStep(next);
  };

  const finish = (finalPlayer: MePlayer | null) => {
    void globalMutate("/api/players/roster");
    router.refresh();
    onDone(finalPlayer);
  };

  // --- Step 1: who are you -------------------------------------------------

  const choose = async (next: Intent) => {
    setIntent(next);
    // Already verified (their first pick belonged to someone else): link
    // straight away, no second text.
    if (me?.verified && !me.player) {
      setBusy(true);
      setError("");
      const { ok, data } = await postJson("/api/auth/claim", intentBody(next));
      setBusy(false);
      if (!ok) {
        setError(data.error ?? "Could not link your number.");
        void reloadListed();
        return;
      }
      onMeChange(data.me as MeResponse);
      goTo("photo");
      return;
    }
    goTo("phone");
  };

  const chooseExisting = () => {
    const picked = listed?.find((candidate) => candidate.id === selectedId);
    if (!picked) return;
    void choose({ playerId: picked.id, name: formatPlayerName(picked), claimed: picked.claimed });
  };

  const chooseNew = () => {
    const first = firstName.trim();
    const last = lastName.trim();
    if (!first) return;
    // Catch an existing name before paying for a text.
    const fullName = normaliseName(`${first} ${last}`);
    const existing = listed?.find(
      (candidate) => normaliseName(formatPlayerName(candidate)) === fullName
    );
    if (existing) {
      setSelectedId(existing.id);
      setSearch("");
      goTo("pick");
      setNotice(`${formatPlayerName(existing)} is already on the list. Is that you?`);
      return;
    }
    void choose({ firstName: first, lastName: last, name: first });
  };

  // --- Step 2: prove it ----------------------------------------------------

  const phoneCheck = checkPhone(phone);
  const phoneE164 = phoneCheck.ok ? phoneCheck.e164 : null;
  const phoneHint =
    !phoneCheck.ok && phoneTouched && phoneCheck.reason !== "empty"
      ? phoneErrorMessage(phoneCheck.reason)
      : null;

  const sendCode = async () => {
    setPhoneTouched(true);
    if (!phoneE164) return;
    setBusy(true);
    setError("");
    const { ok, data } = await postJson("/api/auth/otp/start", { phone: phoneE164 });
    setBusy(false);
    if (!ok) {
      setError(data.error ?? "Could not send a code.");
      return;
    }
    setCode("");
    goTo("code");
  };

  const verifyCode = async () => {
    setBusy(true);
    setError("");
    const { ok, data } = await postJson("/api/auth/otp/check", {
      phone: phoneE164,
      code,
      intent: intent ? intentBody(intent) : undefined,
    });
    setBusy(false);
    if (!ok) {
      setError(data.error ?? "Could not verify the code.");
      return;
    }
    const nextMe = data.me as MeResponse;
    onMeChange(nextMe);

    if (!nextMe.player) {
      // Verified, but the name they picked belongs to another number.
      setSelectedId(null);
      void reloadListed();
      setStep("pick");
      setError(data.claimError ?? "Pick your name to finish.");
      return;
    }
    if (data.notice) setNotice(data.notice);
    if (nextMe.player.avatar_url && !data.notice) {
      finish(nextMe.player);
      return;
    }
    goTo("photo");
  };

  // --- Step 3: optional photo ----------------------------------------------

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const blob = await prepareAvatar(file);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoBlob(blob);
      setPhotoPreview(URL.createObjectURL(blob));
      setPhotoSource("library");
      if (step === "account" || step === "edit") {
        setPhotoFromAccount(true);
        setStep("photo");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that image.");
    }
  };

  const leavePhotoStep = (nextMe: MeResponse | undefined) => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoBlob(null);
    setPhotoPreview(null);
    setCameraOpen(false);
    setNotice("");
    if (photoFromAccount) {
      setPhotoFromAccount(false);
      goTo("edit");
      router.refresh();
      return;
    }
    finish(nextMe?.player ?? null);
  };

  const savePhoto = async () => {
    if (!photoBlob || !me) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", photoBlob, photoBlob.type === "image/webp" ? "avatar.webp" : "avatar.jpg");
    const response = await fetch("/api/auth/avatar", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(data.error ?? "Could not save photo.");
      return;
    }
    const nextMe: MeResponse = {
      ...me,
      player: me.player ? { ...me.player, avatar_url: data.avatar_url } : null,
    };
    onMeChange(nextMe);
    leavePhotoStep(nextMe);
  };

  // --- Account ---------------------------------------------------------------

  const removePhoto = async () => {
    if (!me?.player) return;
    setBusy(true);
    setError("");
    const response = await fetch("/api/auth/avatar", { method: "DELETE" });
    setBusy(false);
    if (!response.ok) {
      setError("Could not remove photo.");
      return;
    }
    onMeChange({ ...me, player: { ...me.player, avatar_url: null } });
    router.refresh();
  };

  // Positions: null means "not touched", so the form shows what's saved.
  const [primaryDraft, setPrimaryDraft] = useState<Position | null>(null);
  const [secondaryDraft, setSecondaryDraft] = useState<Position | "" | null>(null);
  const primaryValue: Position | "" = primaryDraft ?? player?.primary_position ?? "";
  const secondaryRaw: Position | "" = secondaryDraft ?? player?.secondary_position ?? "";
  // A second position can't repeat the first.
  const secondaryValue: Position | "" = secondaryRaw === primaryValue ? "" : secondaryRaw;
  const positionsDirty =
    primaryValue !== (player?.primary_position ?? "") ||
    secondaryValue !== (player?.secondary_position ?? "");

  const savePositions = async () => {
    if (!me?.player || !primaryValue) return;
    setBusy(true);
    setError("");
    const response = await fetch("/api/auth/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        primaryPosition: primaryValue,
        secondaryPosition: secondaryValue || null,
      }),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(data.error ?? "Could not save your positions.");
      return;
    }
    onMeChange({
      ...me,
      player: {
        ...me.player,
        primary_position: data.primary_position,
        secondary_position: data.secondary_position,
      },
    });
    setPrimaryDraft(null);
    setSecondaryDraft(null);
    goTo("account");
  };

  const signedOut: MeResponse = { verified: false, player: null };

  const signOut = async () => {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" });
    setBusy(false);
    onMeChange(signedOut);
    router.refresh();
    onDone(null);
  };

  const sendDeleteCode = async () => {
    setBusy(true);
    setError("");
    const { ok, data } = await postJson("/api/auth/profile/delete-code", {});
    setBusy(false);
    if (!ok) {
      setError(data.error ?? "Could not send a code.");
      return;
    }
    setDeleteCode("");
    setDeleteCodeSent(true);
  };

  const deleteProfile = async () => {
    setBusy(true);
    setError("");
    const response = await fetch("/api/auth/profile", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: deleteCode }),
    });
    setBusy(false);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "Could not delete your profile.");
      return;
    }
    onMeChange(signedOut);
    finish(null);
  };

  // Read once when the sheet opens (it only renders in the browser).
  const [lastPlayerId] = useState(readLastSignedInPlayer);
  const filteredListed = useMemo(() => {
    const query = search.trim().toLowerCase();
    const allowed = onlyPlayerIds ? new Set(onlyPlayerIds) : null;
    const matches = (listed ?? []).filter(
      (candidate) =>
        (!allowed || allowed.has(candidate.id)) &&
        formatPlayerName(candidate).toLowerCase().includes(query)
    );
    // Last player signed in on this device goes first.
    const last = matches.find((candidate) => candidate.id === lastPlayerId);
    return last ? [last, ...matches.filter((candidate) => candidate !== last)] : matches;
  }, [listed, search, lastPlayerId, onlyPlayerIds]);

  const selectedPlayer = listed?.find((candidate) => candidate.id === selectedId) ?? null;
  const intentName = intent?.name ?? "";

  const title =
    step === "pick"
      ? "Which player are you?"
      : step === "create"
        ? "Add yourself"
        : step === "phone"
          ? intentName
            ? `Confirm it's you, ${intentName.split(" ")[0]}`
            : "Confirm it's you"
          : step === "code"
            ? "Enter your code"
            : step === "photo"
              ? photoFromAccount
                ? "Update your photo"
                : `Add your photo${player ? `, ${player.first_name}` : ""}`
              : step === "delete"
                ? `Leaving us${player ? `, ${player.first_name}` : ""}?`
                : step === "edit"
                  ? "Edit profile"
                  : "Your profile";

  return (
    <Modal
      isOpen
      title={title}
      subtitle={step === "pick" ? reason : undefined}
      onClose={onClose}
      position="top"
      closeVariant="icon"
      closeOnBackdrop={false}
    >
      <div className="space-y-3">
        {/* Shared by the photo step and the profile's pencil menu. */}
        <input
          ref={selfieInputRef}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={(event) => {
            void pickPhoto(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <input
          ref={libraryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            void pickPhoto(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {notice ? <p className="ui-banner ui-banner-warning">{notice}</p> : null}

        {step === "pick" ? (
          <div className="flex min-h-0 flex-col">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="ui-input text-sm"
              placeholder="Search players..."
            />
            <div className="mt-3 max-h-[40vh] overflow-y-auto">
              {listed === null ? (
                <div className="space-y-1">
                  <div className="ui-skeleton h-10" />
                  <div className="ui-skeleton h-10" />
                  <div className="ui-skeleton h-10" />
                </div>
              ) : filteredListed.length === 0 ? (
                <p className="px-1 py-2 text-xs text-[var(--color-text-secondary)]">
                  {listed.length === 0 ? "No players yet." : "No players match."}
                </p>
              ) : (
                filteredListed.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(candidate.id);
                      setNotice("");
                    }}
                    aria-pressed={selectedId === candidate.id}
                    className={`mb-2 flex w-full items-center gap-3 rounded-[8px] border border-[var(--color-border)] px-4 py-3 text-left text-sm font-semibold transition-colors ${
                      selectedId === candidate.id
                        ? "bg-[rgba(31,122,99,0.2)] text-[var(--color-primary-dark)]"
                        : "bg-[var(--off-white-green)] text-[var(--color-text)] hover:bg-[rgba(31,122,99,0.06)]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {formatPlayerName(candidate)}
                      {candidate.claimed ? (
                        <span
                          className="ml-1.5 inline-flex h-[15px] w-[15px] items-center justify-center rounded-full bg-[var(--color-success)] align-[-2px] text-white"
                          title="Verified"
                        >
                          <svg viewBox="0 0 12 12" className="h-[9px] w-[9px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M2.5 6.2 5 8.5l4.5-5" />
                          </svg>
                          <span className="sr-only">Verified</span>
                        </span>
                      ) : null}
                      {candidate.id === lastPlayerId ? (
                        <span className="ml-2 rounded-full bg-[rgba(232,184,75,0.25)] px-2 py-0.5 align-[1px] text-[9px] font-bold uppercase tracking-[0.06em] text-[var(--color-primary-dark)]">
                          Last signed in
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-[var(--color-text-secondary)]">
                      {candidate.games_played} game{candidate.games_played === 1 ? "" : "s"}
                    </span>
                  </button>
                ))
              )}
            </div>
            {selectedPlayer?.claimed ? (
              <p className="mt-3 text-center text-xs text-[var(--color-text-secondary)]">
                Welcome back, {selectedPlayer.first_name}. We&apos;ll text the number you verified with.
              </p>
            ) : null}
            <button
              type="button"
              className="ui-btn ui-btn-primary mt-3 w-full"
              disabled={busy || !selectedPlayer}
              onClick={chooseExisting}
            >
              {selectedPlayer ? `I'm ${formatPlayerName(selectedPlayer)}` : "Select your name"}
            </button>
            {/* A vote list is the game's line-up: a brand-new name can't be in it. */}
            {onlyPlayerIds ? null : (
              <button
                type="button"
                className="ui-btn ui-btn-secondary mt-2 w-full"
                onClick={() => {
                  setNotice("");
                  goTo("create");
                }}
              >
                Add me to the list
              </button>
            )}
          </div>
        ) : null}

        {step === "create" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              chooseNew();
            }}
          >
            <label className="ui-label" htmlFor="auth-first">
              First name
            </label>
            <input
              id="auth-first"
              type="text"
              autoComplete="given-name"
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              placeholder="First name (or nickname)"
              className="ui-input mt-2"
              autoFocus
            />
            <label className="ui-label mt-3" htmlFor="auth-last">
              Last name (optional)
            </label>
            <input
              id="auth-last"
              type="text"
              autoComplete="family-name"
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              className="ui-input mt-2"
            />
            <button
              type="submit"
              className="ui-btn ui-btn-primary mt-4 w-full"
              disabled={busy || !firstName.trim()}
            >
              Continue
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-secondary mt-2 w-full"
              onClick={() => goTo("pick")}
            >
              Back to the list
            </button>
          </form>
        ) : null}

        {step === "phone" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendCode();
            }}
          >
            <p className="text-sm text-[var(--color-text-secondary)]">
              {intent && "claimed" in intent && intent.claimed
                ? `Welcome back, ${intent.name}. Enter the number you verified with and we'll text you a code.`
                : "We'll text you a code so nobody else can play or vote as you. Once every 90 days."}
            </p>
            <label className="ui-label mt-4" htmlFor="auth-phone">
              Mobile number
            </label>
            <div className="relative mt-2">
              {/* The country code is implied, not typed: 07..., 7... and +44...
                  all work. Typing another +code overrides it. */}
              {phone.trim().startsWith("+") ? null : (
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-[var(--color-text-secondary)]">
                  +{DEFAULT_COUNTRY_CODE}
                </span>
              )}
              <input
                id="auth-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/[^\d+\s()-]/g, ""))}
                onBlur={() => setPhoneTouched(true)}
                className={`ui-input text-base ${phone.trim().startsWith("+") ? "" : "pl-14"} ${
                  phoneHint ? "border-[var(--color-danger)]" : ""
                }`}
                placeholder="07700 900123"
                aria-invalid={Boolean(phoneHint)}
                aria-describedby="auth-phone-hint"
                autoFocus
              />
            </div>
            <p
              id="auth-phone-hint"
              className={`mt-2 min-h-[1rem] text-xs ${
                phoneHint ? "text-[var(--color-danger)]" : "text-[var(--color-text-secondary)]"
              }`}
            >
              {phoneHint ??
                (phoneE164
                  ? `We'll text ${formatPhoneForDisplay(phoneE164)}`
                  : "UK mobile, e.g. 07700 900123")}
            </p>
            <button
              type="submit"
              className="ui-btn ui-btn-primary mt-3 w-full"
              disabled={busy || !phoneE164}
            >
              {busy ? "Sending..." : "Text me a code"}
            </button>
            <button
              type="button"
              className="mt-3 w-full text-center text-xs font-semibold text-[var(--color-text-secondary)]"
              onClick={() => goTo("pick")}
            >
              {intentName ? `Not ${intentName}? Go back` : "Go back"}
            </button>
            <p className="mt-4 text-[11px] leading-snug text-[var(--color-text-secondary)]">
              Your number is only used to sign you in and is never shown to anyone. Your photo, if
              you add one, is visible to anyone using the app. Delete both anytime from your
              profile.
            </p>
          </form>
        ) : null}

        {step === "code" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void verifyCode();
            }}
          >
            <p className="text-sm text-[var(--color-text-secondary)]">
              Sent to{" "}
              <span className="font-semibold text-[var(--color-text)]">
                {phoneE164 ? formatPhoneForDisplay(phoneE164) : phone}
              </span>
              .
            </p>
            <label className="ui-label mt-4" htmlFor="auth-code">
              Code
            </label>
            <input
              id="auth-code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={10}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              className="ui-input mt-2 text-center text-lg tracking-[0.4em]"
              placeholder="••••"
              autoFocus
            />
            <button
              type="submit"
              className="ui-btn ui-btn-primary mt-4 w-full"
              disabled={busy || code.length < 4}
            >
              {busy ? "Checking..." : "Verify"}
            </button>
            <div className="mt-3 flex items-center justify-between text-xs">
              <button
                type="button"
                className="font-semibold text-[var(--color-text-secondary)]"
                onClick={() => goTo("phone")}
              >
                Change number
              </button>
              <button
                type="button"
                className="font-semibold text-[var(--color-primary-dark)]"
                onClick={() => void sendCode()}
                disabled={busy}
              >
                Resend code
              </button>
            </div>
          </form>
        ) : null}

        {step === "photo" ? (
          cameraOpen ? (
            <SelfieCamera
              firstName={player?.first_name}
              onCapture={(blob) => {
                if (photoPreview) URL.revokeObjectURL(photoPreview);
                setPhotoBlob(blob);
                setPhotoPreview(URL.createObjectURL(blob));
                setPhotoSource("camera");
                setCameraOpen(false);
              }}
              onCancel={() => setCameraOpen(false)}
              onFallback={() => {
                setCameraOpen(false);
                selfieInputRef.current?.click();
              }}
            />
          ) : (
            <div className="text-center">
              <p className="text-sm text-[var(--color-text-secondary)]">
                {photoPreview
                  ? `Looking good${player ? `, ${player.first_name}` : ""}. Happy with this one?`
                  : "So everyone can spot you on the team sheet."}
              </p>

              <div className="mt-5 flex justify-center">
                <div
                  className={`rounded-full p-1 ${
                    photoPreview
                      ? "bg-[var(--color-rank-gold)]"
                      : "border-2 border-dashed border-[rgba(15,61,52,0.2)]"
                  }`}
                >
                  {photoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                    <img src={photoPreview} alt="" className="h-32 w-32 rounded-full object-cover" />
                  ) : (
                    <PlayerAvatar player={player} className="h-32 w-32 text-3xl" />
                  )}
                </div>
              </div>

              {photoPreview ? (
                <>
                  <button
                    type="button"
                    className="ui-btn ui-btn-primary mt-6 w-full"
                    onClick={() => void savePhoto()}
                    disabled={busy || !photoBlob}
                  >
                    {busy ? "Saving..." : "Use this photo"}
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary mt-2 w-full"
                    onClick={() =>
                      photoSource === "camera"
                        ? setCameraOpen(true)
                        : libraryInputRef.current?.click()
                    }
                    disabled={busy}
                  >
                    {photoSource === "camera" ? "Retake" : "Choose another"}
                  </button>
                </>
              ) : (
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="ui-btn ui-btn-primary w-full"
                    onClick={() => setCameraOpen(true)}
                    disabled={busy}
                  >
                    Take a selfie
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary w-full"
                    onClick={() => libraryInputRef.current?.click()}
                    disabled={busy}
                  >
                    Choose photo
                  </button>
                </div>
              )}

              <button
                type="button"
                className="mt-4 w-full text-center text-xs font-semibold text-[var(--color-text-secondary)]"
                onClick={() => leavePhotoStep(me)}
                disabled={busy}
              >
                {photoFromAccount ? "Cancel" : player?.avatar_url ? "Keep my current photo" : "Skip for now"}
              </button>
            </div>
          )
        ) : null}

        {step === "account" && player ? (
          <div>
            <div className="flex items-center gap-3">
              {/* The whole avatar is the edit control; the badge just says so. */}
              <button
                type="button"
                onClick={() => goTo("edit")}
                className="group relative shrink-0 rounded-full"
                aria-label="Edit profile"
              >
                <PlayerAvatar player={player} className="h-16 w-16 text-lg" />
                <span className="absolute -bottom-1 -right-1 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[var(--off-white-green)] text-[var(--color-primary-dark)] shadow-[0_2px_6px_rgba(15,61,52,0.25)] transition group-active:scale-95">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  {/* No primary position yet: flag the edit control itself. */}
                  {player.primary_position ? null : (
                    <span className="absolute -right-2 -top-2 inline-flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-[var(--color-danger)] text-[9px] font-bold leading-none text-white">
                      !<span className="sr-only">Add your position</span>
                    </span>
                  )}
                </span>
              </button>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-[var(--color-text)]">
                  {formatPlayerName(player)}
                </p>
                <p className="text-xs font-semibold text-[var(--color-text-secondary)]">Verified</p>
              </div>
            </div>

            {openGame ? (
              myGameEntry || joinedSlot ? (
                <Link
                  href="/"
                  onClick={() => onDone(player)}
                  className="relative mt-4 flex items-center justify-center gap-3 rounded-[8px] border border-[rgba(22,163,74,0.25)] bg-[rgba(22,163,74,0.08)] px-4 py-3 text-sm font-semibold text-[var(--color-text)]"
                >
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-success)] text-white">
                    <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 6.2 5 8.5l4.5-5" />
                    </svg>
                  </span>
                  <span className="min-w-0">
                    You&apos;re in for {formatShortGameweekDate(openGame.game_date)}
                  </span>
                  <svg viewBox="0 0 24 24" className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </Link>
              ) : (
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary-strong mt-4 w-full border"
                  onClick={() => void joinThisWeek()}
                  disabled={busy}
                >
                  {busy ? "Joining..." : `Join ${formatShortGameweekDate(openGame.game_date)}'s game`}
                </button>
              )
            ) : null}

            <div className="mt-4 rounded-[8px] border border-[var(--color-border)] bg-[var(--off-white-green)] px-4 py-3 text-center text-sm">
              {stats ? (
                <p className="text-[var(--color-text)]">{lastPlayedLabel(stats)}</p>
              ) : (
                <div className="ui-skeleton mx-auto h-4 w-40" />
              )}
              {stats && stats.gamesPlayed > 0 ? (
                <Link
                  href={leaguePlayerHref(player.id)}
                  onClick={() => {
                    // Already on this exact URL? The link won't change it, so
                    // tell the league table directly to open the drawer.
                    window.dispatchEvent(
                      new CustomEvent(OPEN_PLAYER_DRAWER_EVENT, { detail: player.id })
                    );
                    onDone(player);
                  }}
                  className="ui-btn ui-btn-primary mt-3 w-full"
                >
                  See my game stats
                </Link>
              ) : null}
            </div>

            <button
              type="button"
              className="ui-btn ui-btn-secondary mx-auto mt-4 flex w-4/5"
              onClick={() => void signOut()}
              disabled={busy}
            >
              Sign out
            </button>
          </div>
        ) : null}

        {/* Its own screen, like the sign-in steps, rather than a menu that
            unfolds inside the profile. */}
        {step === "edit" && player ? (
          <div className="text-center">
            <div className="flex justify-center">
              <div
                className={`rounded-full p-1 ${
                  player.avatar_url
                    ? "bg-[var(--color-rank-gold)]"
                    : "border-2 border-dashed border-[rgba(15,61,52,0.2)]"
                }`}
              >
                <PlayerAvatar player={player} className="h-28 w-28 text-3xl" />
              </div>
            </div>
            <p className="mt-3 text-base font-semibold text-[var(--color-text)]">
              {formatPlayerName(player)}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="ui-btn ui-btn-primary w-full"
                onClick={() => {
                  setPhotoFromAccount(true);
                  setCameraOpen(true);
                  goTo("photo");
                }}
                disabled={busy}
              >
                Take a selfie
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-secondary w-full"
                onClick={() => libraryInputRef.current?.click()}
                disabled={busy}
              >
                Choose photo
              </button>
            </div>
            {player.avatar_url ? (
              <button
                type="button"
                className="ui-btn ui-btn-secondary mt-2 w-full text-[var(--color-danger)]"
                onClick={() => void removePhoto()}
                disabled={busy}
              >
                {busy ? "Removing..." : "Remove photo"}
              </button>
            ) : null}

            <form
              className="mt-6 border-t border-[var(--color-border)] pt-5 text-left"
              onSubmit={(event) => {
                event.preventDefault();
                void savePositions();
              }}
            >
              <label className="ui-label" htmlFor="profile-primary-position">
                Primary position
              </label>
              <select
                id="profile-primary-position"
                required
                value={primaryValue}
                onChange={(event) => {
                  setPrimaryDraft(event.target.value as Position);
                }}
                className={`ui-input mt-2 ${
                  primaryValue ? "" : "border-[var(--color-danger)] text-[var(--color-danger)]"
                }`}
                aria-invalid={!primaryValue}
                aria-describedby="profile-primary-position-hint"
              >
                <option value="" disabled>
                  Choose a position
                </option>
                {POSITIONS.map((position) => (
                  <option key={position.value} value={position.value}>
                    {position.label}
                  </option>
                ))}
              </select>
              {primaryValue ? null : (
                <p
                  id="profile-primary-position-hint"
                  className="mt-1.5 text-xs font-medium text-[var(--color-danger)]"
                >
                  Required
                </p>
              )}
              <label className="ui-label mt-3" htmlFor="profile-secondary-position">
                Secondary position (optional)
              </label>
              <select
                id="profile-secondary-position"
                value={secondaryValue}
                onChange={(event) => {
                  setSecondaryDraft(event.target.value as Position | "");
                }}
                className="ui-input mt-2"
                disabled={!primaryValue}
              >
                <option value="">None</option>
                {POSITIONS.filter((position) => position.value !== primaryValue).map(
                  (position) => (
                    <option key={position.value} value={position.value}>
                      {position.label}
                    </option>
                  )
                )}
              </select>
              <button
                type="submit"
                className="ui-btn ui-btn-primary mt-4 w-full"
                disabled={busy || !primaryValue || !positionsDirty}
              >
                {busy ? "Saving..." : "Save positions"}
              </button>
            </form>

            <button
              type="button"
              className="mt-4 w-full text-center text-xs font-semibold text-[var(--color-text-secondary)]"
              onClick={() => goTo("account")}
              disabled={busy}
            >
              Back to profile
            </button>
            <button
              type="button"
              className="mt-6 w-full text-center text-[11px] font-medium text-[var(--color-text-secondary)] opacity-60 hover:opacity-100"
              onClick={() => {
                setDeleteCodeSent(false);
                goTo("delete");
              }}
            >
              Delete my profile
            </button>
          </div>
        ) : null}

        {step === "delete" && player ? (
          <div>
            <div className="flex flex-col items-center text-center">
              <PlayerAvatar player={player} className="h-20 w-20 text-xl" />
              <p className="mt-3 text-sm text-[var(--color-text)]">
                Deleting your profile removes your phone number
                {player.avatar_url ? " and photo" : ""} and signs you out on every device.
              </p>
            </div>

            {/* What they keep, in their own numbers, so it doesn't read like
                their history disappears with the profile. */}
            <div className="mt-4 rounded-[8px] border border-[var(--color-border)] bg-[var(--off-white-green)] px-4 py-3 text-sm">
              <p className="font-semibold text-[var(--color-text)]">
                Your football stays, {player.first_name}
              </p>
              <p className="mt-1 text-[var(--color-text-secondary)]">
                {stats && stats.gamesPlayed > 0
                  ? `All ${stats.gamesPlayed} game${stats.gamesPlayed === 1 ? "" : "s"} and your ${stats.record.w}W ${stats.record.d}D ${stats.record.l}L record stay on the league table.`
                  : "Your name stays on the list and any results stay as they are."}{" "}
                Pick &ldquo;{formatPlayerName(player)}&rdquo; and sign in again whenever you
                want back in.
              </p>
            </div>

            {deleteCodeSent ? (
              <form
                className="mt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void deleteProfile();
                }}
              >
                <label className="ui-label" htmlFor="delete-code">
                  Code from the text
                </label>
                <input
                  id="delete-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={10}
                  value={deleteCode}
                  onChange={(event) => setDeleteCode(event.target.value.replace(/\D/g, ""))}
                  className="ui-input mt-2 text-center text-lg tracking-[0.4em]"
                  placeholder="••••"
                  autoFocus
                />
                <button
                  type="submit"
                  className="ui-btn mt-3 w-full border border-[var(--color-danger)] bg-[var(--color-danger)] text-white"
                  disabled={busy || deleteCode.length < 4}
                >
                  {busy ? "Deleting..." : "Delete my profile"}
                </button>
              </form>
            ) : (
              <>
                <p className="mt-4 text-sm text-[var(--color-text-secondary)]">
                  To make sure it&apos;s really you, {player.first_name}, we&apos;ll text a
                  code to your verified number.
                </p>
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary mt-3 w-full"
                  onClick={() => void sendDeleteCode()}
                  disabled={busy}
                >
                  {busy ? "Sending..." : "Text me a code"}
                </button>
              </>
            )}

            <button
              type="button"
              className="mt-3 w-full text-center text-xs font-semibold text-[var(--color-text-secondary)]"
              onClick={() => goTo("edit")}
              disabled={busy}
            >
              Keep my profile
            </button>
          </div>
        ) : null}

        {error ? <p className="ui-banner ui-banner-danger">{error}</p> : null}
      </div>
    </Modal>
  );
}
