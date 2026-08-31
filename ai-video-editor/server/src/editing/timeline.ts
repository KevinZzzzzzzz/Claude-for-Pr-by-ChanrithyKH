// User-facing timeline operations on top of a RoughCutResult (spec section
// 7). Every op mutates the cut list only — the source file is never
// touched, so these are trivially undoable via the project's version
// history (see project/store.ts snapshot/restoreVersion).
import { v4 as uuid } from "uuid";
import type { CutOp, RoughCutResult } from "../types.js";
import { recomputeCutDuration } from "./roughcut.js";

export function restoreSection(result: RoughCutResult, cutId: string): RoughCutResult {
  result.cuts = result.cuts.filter((c) => c.id !== cutId);
  return recomputeCutDuration(result);
}

export function removeSection(result: RoughCutResult, start: number, end: number): RoughCutResult {
  const cut: CutOp = { id: uuid(), start, end, action: "remove", reason: "manual", locked: false, source: "user" };
  result.cuts.push(cut);
  return recomputeCutDuration(result);
}

export function extendCut(result: RoughCutResult, cutId: string, deltaStart: number, deltaEnd: number): RoughCutResult {
  const cut = result.cuts.find((c) => c.id === cutId);
  if (!cut) throw new Error(`Unknown cut: ${cutId}`);
  if (cut.locked) throw new Error("This section is locked.");
  cut.start = Math.max(0, cut.start + deltaStart);
  cut.end = Math.max(cut.start, cut.end + deltaEnd);
  return recomputeCutDuration(result);
}

export function shortenCut(result: RoughCutResult, cutId: string, seconds: number): RoughCutResult {
  return extendCut(result, cutId, seconds / 2, -seconds / 2);
}

export function moveCut(result: RoughCutResult, cutId: string, deltaSeconds: number): RoughCutResult {
  const cut = result.cuts.find((c) => c.id === cutId);
  if (!cut) throw new Error(`Unknown cut: ${cutId}`);
  if (cut.locked) throw new Error("This section is locked.");
  const duration = cut.end - cut.start;
  cut.start = Math.max(0, cut.start + deltaSeconds);
  cut.end = cut.start + duration;
  return recomputeCutDuration(result);
}

export function setLocked(result: RoughCutResult, cutId: string, locked: boolean): RoughCutResult {
  const cut = result.cuts.find((c) => c.id === cutId);
  if (!cut) throw new Error(`Unknown cut: ${cutId}`);
  cut.locked = locked;
  return result;
}

export function lockResult(result: RoughCutResult): RoughCutResult {
  result.lockedAt = new Date().toISOString();
  return result;
}
