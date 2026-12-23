import { prisma } from "@/lib/db";

const MINUTE_MS = 60_000;

export function parseCompleteBy(value: string) {
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] == null ? 23 : Number(match[4]);
  const minute = match[5] == null ? 59 : Number(match[5]);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }
  const pad = (part: number) => String(part).padStart(2, "0");
  const date = new Date(
    `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+05:30`,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

export function completeByInput(value: Date) {
  const ist = new Date(value.getTime() + 5.5 * 60 * 60 * 1000);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

export function isInviteExpired(completeBy: Date | null | undefined, now = Date.now()) {
  if (!completeBy) return false;
  return now >= completeBy.getTime() + MINUTE_MS;
}

export async function inviteExpiredForToken(token: string) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    select: { completeBy: true },
  });
  return isInviteExpired(invite?.completeBy);
}

export async function inviteExpiredForAttempt(attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    select: {
      invite: { select: { completeBy: true } },
      candidate: {
        select: {
          invites: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { completeBy: true },
          },
        },
      },
    },
  });
  if (!attempt) return false;
  return isInviteExpired(attempt.invite?.completeBy ?? attempt.candidate.invites[0]?.completeBy);
}
