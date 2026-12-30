import type { PositionShape } from "@/lib/types";

// Self-declared playing positions. Shared by the Edit profile form and the
// API that saves it; the database checks the same codes.
export const POSITIONS = [
  { value: "def", label: "Defender" },
  { value: "mid", label: "Midfielder" },
  { value: "wide", label: "Wide" },
  { value: "att", label: "Attacker" },
] as const;

export type Position = (typeof POSITIONS)[number]["value"];

export const isPosition = (value: unknown): value is Position =>
  POSITIONS.some((position) => position.value === value);

export const positionLabel = (value: Position | null | undefined) =>
  POSITIONS.find((position) => position.value === value)?.label ?? null;

// Shared by the server-side analysis and the post-match report.

/** Share of a side that must have a primary position before it's read. */
export const MIN_POSITION_COVERAGE = 0.7;
/** Players-who-can-play-there gap that counts as an edge. */
export const POSITION_EDGE = 2;

export const isReadable = (shape: PositionShape) =>
  shape.size > 0 && shape.declared / shape.size >= MIN_POSITION_COVERAGE;

/** Midfielders and wide players: who's in the middle of the park. */
export const middleOf = (shape: PositionShape) => shape.cover.mid + shape.cover.wide;
