export function taskUnlocksAt(startedAt: Date, unlockAfterMin?: number | null) {
  if (!unlockAfterMin || unlockAfterMin <= 0) return null;
  return new Date(startedAt.getTime() + unlockAfterMin * 60_000);
}

export function isTaskLocked(startedAt: Date, unlockAfterMin?: number | null, now = new Date()) {
  const at = taskUnlocksAt(startedAt, unlockAfterMin);
  return Boolean(at && now < at);
}

export function remainingUnlockMs(startedAt: Date, unlockAfterMin?: number | null, now = new Date()) {
  const at = taskUnlocksAt(startedAt, unlockAfterMin);
  if (!at) return 0;
  return Math.max(0, at.getTime() - now.getTime());
}
