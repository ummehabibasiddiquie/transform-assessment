import type { PrismaClient } from "@prisma/client";
import { trackRoleLabel } from "@/lib/assemble";
import { isStaffPaper } from "@/lib/papers";

export const ASSESSMENT_ROUND_KIND = "ASSESSMENT";
export const ASSESSMENT_REVIEW_ROUND_KIND = "ASSESSMENT_REVIEW";

export function isFixedAssessmentRound(kind: string) {
  return kind === ASSESSMENT_ROUND_KIND || kind === ASSESSMENT_REVIEW_ROUND_KIND;
}

export async function trackHasOnlineAssessment(
  prisma: PrismaClient,
  track: { roleName: string; level: string },
) {
  const roleName = trackRoleLabel(track);
  const versions = await prisma.assessmentVersion.findMany({
    where: {
      tasks: { some: {} },
      assessment: {
        status: { not: "ARCHIVED" },
        roleVersion: { role: { name: roleName } },
      },
    },
    select: {
      assessment: {
        select: { name: true, roleVersion: { select: { role: { select: { name: true } } } } },
      },
    },
  });
  return versions.some((version) =>
    isStaffPaper(version.assessment.name, version.assessment.roleVersion.role.name),
  );
}

async function renumberRounds(prisma: PrismaClient, trackId: string, orderedIds: string[]) {
  const current = await prisma.interviewRound.findMany({
    where: { trackId },
    select: { id: true },
  });
  await prisma.$transaction(async (tx) => {
    for (const [index, round] of current.entries()) {
      await tx.interviewRound.update({
        where: { id: round.id },
        data: { sortOrder: -(index + 1) },
      });
    }
    for (const [index, id] of orderedIds.entries()) {
      await tx.interviewRound.update({
        where: { id },
        data: { sortOrder: index + 1 },
      });
    }
  });
}

export async function ensureDefaultRounds(prisma: PrismaClient, trackId: string) {
  const track = await prisma.assessmentTrack.findUnique({ where: { id: trackId } });
  if (!track) return;
  if (!(await trackHasOnlineAssessment(prisma, track))) return;

  const rounds = await prisma.interviewRound.findMany({
    where: { trackId },
    orderBy: { sortOrder: "asc" },
  });
  let assessment =
    rounds.find((round) => round.kind === ASSESSMENT_ROUND_KIND) ??
    rounds.find((round) => round.name.trim().toLowerCase() === "assessment");
  let review =
    rounds.find((round) => round.kind === ASSESSMENT_REVIEW_ROUND_KIND) ??
    rounds.find(
      (round) =>
        round.id !== assessment?.id && round.name.trim().toLowerCase() === "assessment review",
    );

  if (!assessment) {
    assessment = await prisma.interviewRound.create({
      data: {
        trackId,
        sortOrder: (rounds.at(-1)?.sortOrder ?? 0) + 1,
        name: "Assessment",
        purpose: "The candidate completes the online assessment for this role.",
        kind: ASSESSMENT_ROUND_KIND,
        durationMin: track.durationMin || null,
      },
    });
  } else if (
    assessment.kind !== ASSESSMENT_ROUND_KIND ||
    assessment.name !== "Assessment" ||
    (assessment.durationMin == null && track.durationMin)
  ) {
    assessment = await prisma.interviewRound.update({
      where: { id: assessment.id },
      data: {
        kind: ASSESSMENT_ROUND_KIND,
        name: "Assessment",
        durationMin: assessment.durationMin ?? (track.durationMin || null),
        purpose:
          assessment.purpose.trim() || "The candidate completes the online assessment for this role.",
      },
    });
  }

  if (!review) {
    review = await prisma.interviewRound.create({
      data: {
        trackId,
        sortOrder: (rounds.at(-1)?.sortOrder ?? 0) + (assessment ? 2 : 1),
        name: "Assessment review",
        purpose: "Review the candidate’s assessment answers and clarify anything the test left open.",
        kind: ASSESSMENT_REVIEW_ROUND_KIND,
      },
    });
  } else if (review.kind !== ASSESSMENT_REVIEW_ROUND_KIND || review.name !== "Assessment review") {
    review = await prisma.interviewRound.update({
      where: { id: review.id },
      data: {
        kind: ASSESSMENT_REVIEW_ROUND_KIND,
        name: "Assessment review",
        purpose:
          review.purpose.trim() ||
          "Review the candidate’s assessment answers and clarify anything the test left open.",
      },
    });
  }

  const latest = await prisma.interviewRound.findMany({
    where: { trackId },
    orderBy: { sortOrder: "asc" },
  });
  const others = latest.filter((round) => round.id !== assessment.id && round.id !== review.id);
  const orderedIds = [assessment.id, review.id, ...others.map((round) => round.id)];
  const alreadyOrdered =
    latest.length === orderedIds.length &&
    latest.every((round, index) => round.id === orderedIds[index] && round.sortOrder === index + 1);
  if (!alreadyOrdered) {
    await renumberRounds(prisma, trackId, orderedIds);
  }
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
