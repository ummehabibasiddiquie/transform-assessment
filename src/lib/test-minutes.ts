import { MAX_TEST_DURATION_MIN, TEST_DURATION_MIN } from "./invite-email";

export const MIN_TEST_DURATION_MIN = 15;

export function clampTestMinutes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return TEST_DURATION_MIN;
  return Math.min(MAX_TEST_DURATION_MIN, Math.max(MIN_TEST_DURATION_MIN, Math.round(value)));
}

export function parseTestMinutes(raw: string) {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return null;
  return clampTestMinutes(value);
}

export function paperMinuteSplit(totalMin: number) {
  const duration = clampTestMinutes(totalMin);
  const aptitude = Math.max(1, Math.round((duration * 15) / TEST_DURATION_MIN));
  const problemSolving = Math.max(1, Math.round((duration * 15) / TEST_DURATION_MIN));
  const role = Math.max(1, duration - aptitude - problemSolving);
  return { duration, aptitude, problemSolving, role };
}
