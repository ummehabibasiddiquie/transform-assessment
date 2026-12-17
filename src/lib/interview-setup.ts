import type { PrismaClient } from "@prisma/client";

export const DEFAULT_ROUNDS = [
  {
    sortOrder: 1,
    name: "Round 1 · Assessment review",
    purpose: "Review the candidate’s assessment answers and clarify anything the test left open.",
  },
  {
    sortOrder: 2,
    name: "Round 2 · One-to-one interview",
    purpose: "Discuss role fit, judgement, and follow-ups from Round 1.",
  },
] as const;

export async function ensureDefaultRounds(prisma: PrismaClient, trackId: string) {
  const existing = await prisma.interviewRound.count({ where: { trackId } });
  if (existing > 0) return;
  await prisma.interviewRound.createMany({
    data: DEFAULT_ROUNDS.map((round) => ({
      trackId,
      sortOrder: round.sortOrder,
      name: round.name,
      purpose: round.purpose,
    })),
  });
}

export async function ensureDefaultRoundsForTracks(prisma: PrismaClient, trackIds: string[]) {
  for (const trackId of trackIds) {
    await ensureDefaultRounds(prisma, trackId);
  }
}

function answerText(contentJson: string) {
  try {
    const parsed = JSON.parse(contentJson) as Record<string, unknown>;
    const parts = Object.values(parsed)
      .flatMap((value) => {
        if (typeof value === "string") return [value];
        if (Array.isArray(value)) return value.map((item) => String(item));
        return [];
      })
      .map((item) => item.trim())
      .filter(Boolean);
    return parts.join(" ").trim();
  } catch {
    return contentJson.trim();
  }
}

export async function generateInterviewFollowUps(prisma: PrismaClient, attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: {
      responses: true,
      assessmentVersion: {
        include: { tasks: { orderBy: { sequence: "asc" } } },
      },
    },
  });
  if (!attempt || attempt.status !== "SUBMITTED") return;

  await prisma.interviewFollowUp.deleteMany({
    where: { attemptId, source: { in: ["UNCLEAR", "ANSWER"] } },
  });

  const rows: { prompt: string; source: string }[] = [];
  for (const line of attempt.uncertainties.split(/\n+/).map((item) => item.trim()).filter(Boolean)) {
    rows.push({
      source: "UNCLEAR",
      prompt: `Evaluator noted this is still unclear — ask the candidate: ${line}`,
    });
  }

  for (const task of attempt.assessmentVersion.tasks) {
    const response = attempt.responses.find((item) => item.taskId === task.id);
    const text = response ? answerText(response.contentJson) : "";
    if (!text) {
      rows.push({
        source: "ANSWER",
        prompt: `The candidate left “${task.title}” blank. Ask them to walk through how they would complete it.`,
      });
      continue;
    }
    if (text.length < 40 && (task.responseType === "SHORT" || task.responseType === "PRACTICAL")) {
      rows.push({
        source: "ANSWER",
        prompt: `The written answer for “${task.title}” was brief (“${text.slice(0, 80)}”). Ask them to explain their reasoning and evidence.`,
      });
    }
  }

  if (rows.length === 0) return;
  await prisma.interviewFollowUp.createMany({
    data: rows.map((row) => ({ attemptId, prompt: row.prompt, source: row.source })),
  });
}

export async function findTrackForRoleLabel(prisma: PrismaClient, roleLabel: string) {
  const tracks = await prisma.assessmentTrack.findMany({ where: { status: "ACTIVE" } });
  return (
    tracks.find((track) => `${track.roleName} — ${track.level}` === roleLabel) ??
    tracks.find((track) => track.roleName === roleLabel) ??
    tracks.find((track) => roleLabel.startsWith(track.roleName)) ??
    null
  );
}
