"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { audit } from "@/lib/audit";
import { ensureDefaultRounds } from "@/lib/interview-setup";
import { can } from "@/lib/permissions";
import { trackForCandidate } from "@/lib/round-pipeline";

function setupPath(code: string, query = "") {
  return `/console/library/interview/${code}${query}`;
}

export async function addInterviewRound(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const purpose = String(formData.get("purpose") ?? "").trim();
  const track = await prisma.assessmentTrack.findUnique({ where: { code } });
  if (!track) redirect("/console/library?error=" + encodeURIComponent("That role was not found."));
  if (!name) redirect(setupPath(code, "?error=" + encodeURIComponent("Give the round a name.")));
  await ensureDefaultRounds(prisma, track.id);
  const last = await prisma.interviewRound.findFirst({
    where: { trackId: track.id },
    orderBy: { sortOrder: "desc" },
  });
  await prisma.interviewRound.create({
    data: {
      trackId: track.id,
      sortOrder: (last?.sortOrder ?? 0) + 1,
      name,
      purpose,
    },
  });
  await audit({
    actorId: staff.userId,
    action: "ADD_INTERVIEW_ROUND",
    entity: "InterviewRound",
    entityId: code,
    metadata: { name },
  });
  redirect(setupPath(code, "?saved=round"));
}

export async function saveInterviewRound(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const purpose = String(formData.get("purpose") ?? "").trim();
  if (!name) redirect(setupPath(code, "?error=" + encodeURIComponent("Give the round a name.")));
  await prisma.interviewRound.update({
    where: { id: roundId },
    data: { name, purpose },
  });
  redirect(setupPath(code, "?saved=round"));
}

export async function deleteInterviewRound(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const round = await prisma.interviewRound.findUnique({
    where: { id: roundId },
    include: { track: true },
  });
  if (!round || round.track.code !== code) {
    redirect(setupPath(code, "?error=" + encodeURIComponent("That round was not found.")));
  }
  const count = await prisma.interviewRound.count({ where: { trackId: round.trackId } });
  if (count <= 1) {
    redirect(setupPath(code, "?error=" + encodeURIComponent("Keep at least one interview round for this role.")));
  }
  const saved = await prisma.candidateRoundRecord.count({ where: { roundId } });
  if (saved > 0) {
    redirect(
      setupPath(code, "?error=" + encodeURIComponent("This round already has candidate records, so it stays.")),
    );
  }
  await prisma.interviewRound.delete({ where: { id: roundId } });
  const remaining = await prisma.interviewRound.findMany({
    where: { trackId: round.trackId },
    orderBy: { sortOrder: "asc" },
  });
  for (const [index, item] of remaining.entries()) {
    if (item.sortOrder !== index + 1) {
      await prisma.interviewRound.update({
        where: { id: item.id },
        data: { sortOrder: index + 1 },
      });
    }
  }
  await audit({
    actorId: staff.userId,
    action: "DELETE_INTERVIEW_ROUND",
    entity: "InterviewRound",
    entityId: roundId,
  });
  redirect(setupPath(code, "?saved=round"));
}

export async function addInterviewQuestion(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const prompt = String(formData.get("prompt") ?? "").trim();
  if (!prompt) redirect(setupPath(code, "?error=" + encodeURIComponent("Write the suggested question.")));
  const last = await prisma.interviewQuestion.findFirst({
    where: { roundId },
    orderBy: { sortOrder: "desc" },
  });
  await prisma.interviewQuestion.create({
    data: { roundId, prompt, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  await audit({
    actorId: staff.userId,
    action: "ADD_INTERVIEW_QUESTION",
    entity: "InterviewQuestion",
    entityId: roundId,
  });
  redirect(setupPath(code, "?saved=question"));
}

export async function deleteInterviewQuestion(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const questionId = String(formData.get("questionId") ?? "").trim();
  await prisma.interviewQuestion.delete({ where: { id: questionId } });
  redirect(setupPath(code, "?saved=question"));
}

async function candidateTrack(candidateId: string) {
  const candidate = await prisma.candidate.findUnique({
    where: { id: candidateId },
    include: {
      attempts: { orderBy: { startedAt: "desc" }, take: 1, select: { status: true } },
      invites: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          assessmentVersion: {
            include: { assessment: { include: { roleVersion: { include: { role: true } } } } },
          },
        },
      },
    },
  });
  if (!candidate) return null;
  const track = await trackForCandidate(prisma, candidate);
  return { candidate, track };
}

export async function assignCandidateRound(formData: FormData) {
  const staff = await requireStaff("decide");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const interviewerId = String(formData.get("interviewerId") ?? "").trim();
  const loaded = await candidateTrack(candidateId);
  const round = await prisma.interviewRound.findUnique({ where: { id: roundId } });
  const interviewer = interviewerId
    ? await prisma.user.findFirst({ where: { id: interviewerId, active: true } })
    : null;
  if (!loaded?.track || !round || round.trackId !== loaded.track.id) {
    redirect(`/console/candidates/${candidateId}?error=` + encodeURIComponent("That round was not found."));
  }
  if (!interviewer) {
    redirect(`/console/candidates/${candidateId}?error=` + encodeURIComponent("Choose an interviewer."));
  }
  if (!loaded.candidate.trackCode) {
    await prisma.candidate.update({
      where: { id: candidateId },
      data: { trackCode: loaded.track.code },
    });
  }
  await prisma.candidateRoundRecord.upsert({
    where: { candidateId_roundId: { candidateId, roundId } },
    update: { interviewerId },
    create: { candidateId, roundId, interviewerId },
  });
  await audit({
    actorId: staff.userId,
    action: "ASSIGN_ROUND_INTERVIEWER",
    entity: "Candidate",
    entityId: candidateId,
    metadata: { roundId, interviewerId },
  });
  redirect(`/console/candidates/${candidateId}?saved=assign`);
}

export async function saveCandidateRound(formData: FormData) {
  const staff = await requireStaff("viewCandidates");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const loaded = await candidateTrack(candidateId);
  const round = await prisma.interviewRound.findUnique({
    where: { id: roundId },
    include: { track: true },
  });
  const existing = await prisma.candidateRoundRecord.findUnique({
    where: { candidateId_roundId: { candidateId, roundId } },
  });
  const roundsOnly = (loaded?.candidate.invites.length ?? 0) === 0;
  const submitted = loaded?.candidate.attempts[0]?.status === "SUBMITTED";
  if (!loaded?.candidate || !loaded.track || !round || round.trackId !== loaded.track.id) {
    redirect(`/console/candidates/${candidateId}?error=` + encodeURIComponent("That round was not found."));
  }
  if (!roundsOnly && !submitted) {
    redirect(
      `/console/candidates/${candidateId}?error=` +
        encodeURIComponent("Round feedback starts after the test is submitted."),
    );
  }
  const assignedToStaff = existing?.interviewerId === staff.userId;
  if (!can(staff.role, "decide") && !assignedToStaff) {
    redirect(
      `/console/candidates/${candidateId}?error=` +
        encodeURIComponent("This round is assigned to another interviewer."),
    );
  }
  if (!loaded.candidate.trackCode) {
    await prisma.candidate.update({
      where: { id: candidateId },
      data: { trackCode: loaded.track.code },
    });
  }
  const candidate = loaded.candidate;
  const notes = String(formData.get("notes") ?? "").trim();
  let outcome = String(formData.get("outcome") ?? "").trim();
  const ratingRaw = String(formData.get("rating") ?? "").trim();
  const rating = ratingRaw ? Number(ratingRaw) : null;
  const data: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("field-")) continue;
    data[key.slice(6)] = String(value).trim();
  }
  if (!outcome) {
    const { suggestedOutcome } = await import("@/lib/hiring-process");
    outcome = suggestedOutcome(loaded.track.code, round.kind, loaded.track.level, data)?.outcome ?? "";
  }
  await prisma.candidateRoundRecord.upsert({
    where: { candidateId_roundId: { candidateId, roundId } },
    update: {
      notes,
      outcome,
      rating: rating != null && Number.isFinite(rating) ? Math.round(rating) : null,
      dataJson: JSON.stringify(data),
      updatedById: staff.userId,
    },
    create: {
      candidateId,
      roundId,
      notes,
      outcome,
      rating: rating != null && Number.isFinite(rating) ? Math.round(rating) : null,
      dataJson: JSON.stringify(data),
      updatedById: staff.userId,
    },
  });
  if (roundsOnly && candidate.status !== "DECIDED") {
    await prisma.candidate.update({
      where: { id: candidateId },
      data: { status: "IN_PROGRESS" },
    });
  }
  await audit({
    actorId: staff.userId,
    action: "SAVE_CANDIDATE_ROUND",
    entity: "Candidate",
    entityId: candidateId,
    metadata: { roundId, outcome },
  });
  redirect(
    `/console/candidates/${candidateId}?saved=` +
      encodeURIComponent(outcome === "PROCEED" || outcome === "ADVANCE" ? "proceed" : "round"),
  );
}

export async function addCandidateFollowUp(formData: FormData) {
  await requireStaff("viewCandidates");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  const attemptId = String(formData.get("attemptId") ?? "").trim();
  const prompt = String(formData.get("prompt") ?? "").trim();
  if (!prompt) redirect(`/console/candidates/${candidateId}`);
  await prisma.interviewFollowUp.create({
    data: { attemptId, prompt, source: "MANUAL" },
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function deleteCandidateFollowUp(formData: FormData) {
  await requireStaff("viewCandidates");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  const followUpId = String(formData.get("followUpId") ?? "").trim();
  await prisma.interviewFollowUp.delete({ where: { id: followUpId } });
  redirect(`/console/candidates/${candidateId}`);
}
