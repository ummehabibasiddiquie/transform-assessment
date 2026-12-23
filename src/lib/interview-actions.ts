"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { audit } from "@/lib/audit";
import {
  ensureDefaultRounds,
  isFixedAssessmentRound,
  trackHasOnlineAssessment,
} from "@/lib/interview-setup";
import { can } from "@/lib/permissions";
import { trackForCandidate } from "@/lib/round-pipeline";
import { isInviteExpired } from "@/lib/invite-expiry";

function setupPath(code: string, query = "") {
  return `/console/library/interview/${code}${query}`;
}

export async function addInterviewRound(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const purpose = String(formData.get("purpose") ?? "").trim();
  const durationMin = optionalMinutes(formData.get("durationMin"));
  const guidance = String(formData.get("guidance") ?? "").trim();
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
      kind: "GENERAL",
      durationMin,
      guidance,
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
  const durationMin = optionalMinutes(formData.get("durationMin"));
  const guidance = String(formData.get("guidance") ?? "").trim();
  if (!name) redirect(setupPath(code, "?error=" + encodeURIComponent("Give the round a name.")));
  const round = await prisma.interviewRound.findUnique({
    where: { id: roundId },
    include: { track: true },
  });
  if (!round || round.track.code !== code) {
    redirect(setupPath(code, "?error=" + encodeURIComponent("That round was not found.")));
  }
  const fixed =
    isFixedAssessmentRound(round.kind) && (await trackHasOnlineAssessment(prisma, round.track));
  await prisma.interviewRound.update({
    where: { id: roundId },
    data: {
      name: fixed ? round.name : name,
      purpose,
      durationMin,
      guidance,
    },
  });
  redirect(setupPath(code, "?saved=round"));
}

function optionalMinutes(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const minutes = Number(raw);
  if (!Number.isInteger(minutes) || minutes < 1) return null;
  return minutes;
}

export async function moveInterviewRound(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const direction = String(formData.get("direction") ?? "");
  const round = await prisma.interviewRound.findUnique({
    where: { id: roundId },
    include: { track: true },
  });
  if (!round || round.track.code !== code) {
    redirect(setupPath(code, "?error=" + encodeURIComponent("That round was not found.")));
  }
  const rounds = await prisma.interviewRound.findMany({
    where: { trackId: round.trackId },
    orderBy: { sortOrder: "asc" },
  });
  const locked = await trackHasOnlineAssessment(prisma, round.track);
  if (locked && isFixedAssessmentRound(round.kind)) {
    redirect(
      setupPath(code, "?error=" + encodeURIComponent("Assessment and Assessment review stay as round 1 and round 2.")),
    );
  }
  const index = rounds.findIndex((item) => item.id === round.id);
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  const target = rounds[targetIndex];
  if (locked && target && isFixedAssessmentRound(target.kind)) {
    redirect(
      setupPath(code, "?error=" + encodeURIComponent("Other rounds stay after Assessment and Assessment review.")),
    );
  }
  if (target) {
    await prisma.$transaction([
      prisma.interviewRound.update({ where: { id: round.id }, data: { sortOrder: -1 } }),
      prisma.interviewRound.update({ where: { id: target.id }, data: { sortOrder: round.sortOrder } }),
      prisma.interviewRound.update({ where: { id: round.id }, data: { sortOrder: target.sortOrder } }),
    ]);
  }
  redirect(setupPath(code, "?saved=round"));
}

export async function addRoundCriterion(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roundId = String(formData.get("roundId") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim();
  const guidance = String(formData.get("guidance") ?? "").trim();
  const skillTag = String(formData.get("skillTag") ?? "").trim();
  const maxRaw = String(formData.get("maxScore") ?? "").trim();
  const maxScore = maxRaw ? Number(maxRaw) : null;
  if (!label) redirect(setupPath(code, "?error=" + encodeURIComponent("Give the criterion a name.")));
  const round = await prisma.interviewRound.findUnique({ where: { id: roundId }, include: { track: true } });
  if (!round || round.track.code !== code) {
    redirect(setupPath(code, "?error=" + encodeURIComponent("That round was not found.")));
  }
  const last = await prisma.roundCriterion.findFirst({
    where: { roundId },
    orderBy: { sortOrder: "desc" },
  });
  const base = label.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "criterion";
  let name = base;
  let suffix = 2;
  while (await prisma.roundCriterion.findUnique({ where: { roundId_name: { roundId, name } } })) {
    name = `${base}_${suffix}`;
    suffix += 1;
  }
  await prisma.roundCriterion.create({
    data: {
      roundId,
      name,
      label,
      guidance,
      skillTag,
      maxScore: maxScore != null && Number.isFinite(maxScore) && maxScore > 0 ? maxScore : null,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
  });
  redirect(setupPath(code, "?saved=round"));
}

export async function saveRoundCriterion(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const criterionId = String(formData.get("criterionId") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim();
  const guidance = String(formData.get("guidance") ?? "").trim();
  const skillTag = String(formData.get("skillTag") ?? "").trim();
  const maxRaw = String(formData.get("maxScore") ?? "").trim();
  const maxScore = maxRaw ? Number(maxRaw) : null;
  if (!label) redirect(setupPath(code, "?error=" + encodeURIComponent("Give the criterion a name.")));
  await prisma.roundCriterion.update({
    where: { id: criterionId },
    data: {
      label,
      guidance,
      skillTag,
      maxScore: maxScore != null && Number.isFinite(maxScore) && maxScore > 0 ? maxScore : null,
    },
  });
  redirect(setupPath(code, "?saved=round"));
}

export async function deleteRoundCriterion(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const criterionId = String(formData.get("criterionId") ?? "").trim();
  await prisma.roundCriterion.delete({ where: { id: criterionId } });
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
  if (isFixedAssessmentRound(round.kind) && (await trackHasOnlineAssessment(prisma, round.track))) {
    redirect(
      setupPath(
        code,
        "?error=" + encodeURIComponent("Assessment and Assessment review stay while this role has an assessment."),
      ),
    );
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
  const skillTag = String(formData.get("skillTag") ?? "").trim();
  if (!prompt) redirect(setupPath(code, "?error=" + encodeURIComponent("Write the suggested question.")));
  const last = await prisma.interviewQuestion.findFirst({
    where: { roundId },
    orderBy: { sortOrder: "desc" },
  });
  await prisma.interviewQuestion.create({
    data: { roundId, prompt, skillTag, sortOrder: (last?.sortOrder ?? 0) + 1 },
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
    update: { interviewerId, interviewerName: interviewer.name },
    create: { candidateId, roundId, interviewerId, interviewerName: interviewer.name },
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
    include: { track: true, criteria: true },
  });
  const existing = await prisma.candidateRoundRecord.findUnique({
    where: { candidateId_roundId: { candidateId, roundId } },
  });
  const roundsOnly = (loaded?.candidate.invites.length ?? 0) === 0;
  const submitted = loaded?.candidate.attempts[0]?.status === "SUBMITTED";
  const linkExpired = isInviteExpired(loaded?.candidate.invites[0]?.completeBy);
  if (!loaded?.candidate || !loaded.track || !round || round.trackId !== loaded.track.id) {
    redirect(`/console/candidates/${candidateId}?error=` + encodeURIComponent("That round was not found."));
  }
  if (!roundsOnly && !submitted && !linkExpired) {
    redirect(
      `/console/candidates/${candidateId}?error=` +
        encodeURIComponent("Round feedback starts after the test is submitted."),
    );
  }
  if (!can(staff.role, "viewCandidates")) {
    redirect(
      `/console/candidates/${candidateId}?error=` +
        encodeURIComponent("You cannot save feedback for this round."),
    );
  }
  if (!loaded.candidate.trackCode) {
    await prisma.candidate.update({
      where: { id: candidateId },
      data: { trackCode: loaded.track.code },
    });
  }
  const earlierReject = await prisma.candidateRoundRecord.findFirst({
    where: {
      candidateId,
      outcome: { in: ["REJECT", "DO_NOT_ADVANCE"] },
      round: { trackId: round.trackId, sortOrder: { lt: round.sortOrder } },
    },
  });
  if (earlierReject) {
    redirect(
      `/console/candidates/${candidateId}?error=` +
        encodeURIComponent("An earlier round was rejected, so this pipeline has stopped."),
    );
  }
  const candidate = loaded.candidate;
  const notes = String(formData.get("notes") ?? "").trim();
  const submittedOutcome = String(formData.get("outcome") ?? "").trim();
  const outcomeMap: Record<string, string> = {
    PROCEED: "PROCEED",
    ADVANCE: "PROCEED",
    HOLD: "HOLD",
    FURTHER_EVIDENCE: "HOLD",
    REASSESS: "HOLD",
    RESCHEDULE: "HOLD",
    REJECT: "REJECT",
    DO_NOT_ADVANCE: "REJECT",
  };
  const outcome = outcomeMap[submittedOutcome] ?? "";
  const ratingRaw = String(formData.get("rating") ?? "").trim();
  const rating = ratingRaw ? Number(ratingRaw) : null;
  const interviewerName = String(formData.get("interviewerName") ?? "").trim();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(existing?.dataJson || "{}") as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (
    existing?.outcome &&
    existing.outcome !== outcome &&
    !["PROCEED", "HOLD", "REJECT", ""].includes(existing.outcome) &&
    !data.legacyOutcome
  ) {
    data.legacyOutcome = existing.outcome;
  }
  const recordedAt = new Date();
  const savedRating = rating != null && Number.isFinite(rating) && rating >= 1 && rating <= 5 ? Math.round(rating) : null;
  const saved = await prisma.candidateRoundRecord.upsert({
    where: { candidateId_roundId: { candidateId, roundId } },
    update: {
      notes,
      outcome,
      rating: savedRating,
      dataJson: JSON.stringify(data),
      interviewerName: interviewerName || existing?.interviewerName || "",
      recordedAt,
      updatedById: staff.userId,
    },
    create: {
      candidateId,
      roundId,
      notes,
      outcome,
      rating: savedRating,
      dataJson: JSON.stringify(data),
      interviewerName,
      interviewerId: existing?.interviewerId ?? null,
      recordedAt,
      updatedById: staff.userId,
    },
  });
  for (const criterion of round.criteria) {
    const raw = String(formData.get(`criterion-${criterion.id}`) ?? "").trim();
    if (!raw) {
      await prisma.roundCriterionScore.deleteMany({
        where: { recordId: saved.id, criterionId: criterion.id },
      });
      continue;
    }
    const score = Number(raw);
    if (!Number.isFinite(score)) continue;
    const capped = criterion.maxScore != null ? Math.min(Math.max(score, 0), criterion.maxScore) : Math.max(score, 0);
    await prisma.roundCriterionScore.upsert({
      where: { recordId_criterionId: { recordId: saved.id, criterionId: criterion.id } },
      update: { score: capped },
      create: { recordId: saved.id, criterionId: criterion.id, score: capped },
    });
  }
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
