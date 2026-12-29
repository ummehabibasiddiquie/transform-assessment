"use server";

import { randomBytes } from "crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import {
  clearStaffSession,
  setCandidateSession,
  setStaffSession,
} from "@/lib/auth";
import { assembleSelectedAssessments, parseTestMinutes, trackRoleLabel } from "@/lib/assemble";
import { publishedPapersForInvite } from "@/lib/papers";
import {
  assessmentNeedsBlankFiles,
  oneDriveConfigured,
  prepareCandidateBlankFiles,
} from "@/lib/onedrive";
import { saveClaudeDraft } from "@/lib/auto-evaluate";
import { weightedScore } from "@/lib/scoring";
import { refreshTestScore } from "@/lib/test-score";
import { requireStaff } from "@/lib/access";
import { homePath, STAFF_ROLES, type StaffRole } from "@/lib/permissions";
import { appUrl } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { isInviteExpired, parseCompleteBy } from "@/lib/invite-expiry";
import {
  formatCompleteBy,
  formatDuration,
  inviteEmailHtml,
  inviteEmailSubject,
  inviteEmailText,
  roleNameForMail,
} from "@/lib/invite-email";
import { findTrackForRoleLabel } from "@/lib/interview-setup";

export async function loginStaff(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  let user;
  try {
    user = await prisma.user.findUnique({ where: { email } });
  } catch {
    return {
      error:
        "The live database is not connected. On Vercel, set DATABASE_URL to a Postgres URL and AUTH_SECRET, then redeploy.",
    };
  }
  if (!user || !user.active) {
    return { error: "Those details do not match a staff account." };
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return { error: "Those details do not match a staff account." };
  }
  try {
    await setStaffSession({
      type: "staff",
      userId: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("AUTH_SECRET")) {
      return {
        error:
          "AUTH_SECRET is missing on Vercel. Add it in Environment Variables and redeploy.",
      };
    }
    throw error;
  }
  await audit({
    actorId: user.id,
    action: "LOGIN",
    entity: "User",
    entityId: user.id,
  });
  redirect(homePath(user.role));
}

export async function logoutStaff() {
  await clearStaffSession();
  redirect("/login");
}

function stopInvite(message: string): never {
  redirect("/console/candidates/new?error=" + encodeURIComponent(message));
}

function blankFileInviteMessage(needsSheet: boolean, needsDoc: boolean) {
  const file =
    needsSheet && needsDoc
      ? "a blank Excel file and a blank Word file"
      : needsSheet
        ? "a blank Excel file"
        : "a blank Word file";
  return `The candidate was not invited. This assessment needs ${file} for each candidate, and OneDrive is not set up yet.`;
}

export async function inviteCandidate(formData: FormData) {
  const staff = await requireStaff("invite");

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const trackCode = String(formData.get("trackCode") ?? "").trim();
  const durationMin = parseTestMinutes(String(formData.get("durationMin") ?? ""));
  let assessmentIds = formData.getAll("assessmentId").map((value) => String(value).trim()).filter(Boolean);
  const randomCount = Number(formData.get("randomCount") ?? "");
  const completeBy = String(formData.get("completeBy") ?? "").trim();
  if (!name || !email) {
    stopInvite("Name and email are required.");
  }
  if (!trackCode) {
    stopInvite("Choose a role.");
  }
  const chosenTrack = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!chosenTrack) stopInvite("Choose a role.");
  const inviteKind = String(formData.get("inviteKind") ?? "assessment");
  if (inviteKind === "rounds") {
    const candidate = await prisma.candidate.create({
      data: { name, email, status: "IN_PROGRESS", trackCode },
    });
    await audit({
      actorId: staff.userId,
      action: "ADD_ROUNDS_CANDIDATE",
      entity: "Candidate",
      entityId: candidate.id,
      metadata: { email, trackCode },
    });
    redirect(`/console/candidates/${candidate.id}`);
  }
  if (!completeBy) {
    stopInvite("Set the date and time the candidate should complete the test by.");
  }
  const completeByDate = parseCompleteBy(completeBy);
  if (!completeByDate) {
    stopInvite("Enter a valid date and time the candidate should complete the test by.");
  }
  if (!durationMin) {
    stopInvite("Enter the test duration in minutes.");
  }

  if (assessmentIds.length === 0) {
    const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
    if (!track) stopInvite("Choose a role.");
    const papers = (await publishedPapersForInvite(prisma)).filter(
      (paper) => paper.roleName === trackRoleLabel(track),
    );
    if (papers.length === 0) {
      stopInvite("This role has no ready assessment yet.");
    }
    if (!Number.isInteger(randomCount) || randomCount < 1) {
      stopInvite("Tick the assessments to send, or enter how many to pick at random.");
    }
    if (randomCount > papers.length) {
      stopInvite(`This role has only ${papers.length} ready assessment${papers.length === 1 ? "" : "s"}.`);
    }
    const shuffled = [...papers];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    assessmentIds = shuffled.slice(0, randomCount).map((paper) => paper.value);
  }
  const chosenPapers = await prisma.assessmentVersion.findMany({
    where: { id: { in: assessmentIds }, status: "PUBLISHED" },
    select: { assessment: { select: { needsBlankSheet: true, needsBlankDoc: true } } },
  });
  const needsBlankSheet = chosenPapers.some((paper) => paper.assessment.needsBlankSheet);
  const needsBlankDoc = chosenPapers.some((paper) => paper.assessment.needsBlankDoc);
  if ((needsBlankSheet || needsBlankDoc) && !oneDriveConfigured()) {
    stopInvite(blankFileInviteMessage(needsBlankSheet, needsBlankDoc));
  }
  let assessmentVersion;
  try {
    assessmentVersion = await assembleSelectedAssessments(prisma, assessmentIds, durationMin);
  } catch (error) {
    stopInvite(
      error instanceof Error ? error.message : "Choose a published assessment for this role.",
    );
  }
  if (!assessmentVersion || assessmentVersion.status !== "PUBLISHED") {
    stopInvite("Choose a published assessment for this role.");
  }
  const tasks =
    "tasks" in assessmentVersion && Array.isArray(assessmentVersion.tasks)
      ? assessmentVersion.tasks
      : await prisma.task.findMany({
          where: { assessmentVersionId: assessmentVersion.id },
          select: { sourceId: true },
        });
  if (tasks.length === 0) {
    stopInvite("That paper has no questions yet.");
  }
  const assembled = await prisma.assessmentVersion.findUnique({
    where: { id: assessmentVersion.id },
    include: {
      assessment: { include: { roleVersion: { include: { role: true } } } },
    },
  });
  if (!assembled) stopInvite("Choose a published assessment for this role.");
  for (const task of tasks) {
    if (!("sourceId" in task) || !task.sourceId) continue;
    await prisma.questionExposure.upsert({
      where: { email_sourceId: { email, sourceId: task.sourceId } },
      update: {},
      create: { email, sourceId: task.sourceId },
    });
  }
  
  const candidate = await prisma.candidate.create({
    data: { name, email, status: "INVITED", trackCode },
  });
  const token = randomBytes(18).toString("hex");
  const invite = await prisma.invite.create({
    data: {
      candidateId: candidate.id,
      assessmentVersionId: assessmentVersion.id,
      token,
      completeBy: completeByDate,
    },
  });
  if (assessmentNeedsBlankFiles(assembled.assessment)) {
    try {
      await prepareCandidateBlankFiles({
        candidateId: candidate.id,
        assessmentId: assembled.assessment.id,
        candidateName: candidate.name,
        roleName: assembled.assessment.roleVersion.role.name,
      });
    } catch (error) {
      redirect(
        `/console/candidates/${candidate.id}?error=` +
          encodeURIComponent(
            error instanceof Error
              ? error.message
              : "The blank Excel or Word file could not be created for this candidate.",
          ),
      );
    }
  }
  const mail = await sendInviteMail({
    candidateId: candidate.id,
    completeBy,
  });
  await audit({
    actorId: staff.userId,
    action: "INVITE_CANDIDATE",
    entity: "Candidate",
    entityId: candidate.id,
    metadata: { inviteId: invite.id, email, mail: mail.status },
  });
  redirect(
    mail.status === "sent"
      ? `/console/candidates/${candidate.id}?mail=sent`
      : `/console/candidates/${candidate.id}`,
  );
}

export async function resendInviteEmail(formData: FormData) {
  await requireStaff("invite");
  const candidateId = String(formData.get("candidateId") ?? "");
  const completeBy = String(formData.get("completeBy") ?? "").trim();
  if (!candidateId || !completeBy) {
    throw new Error("Set the date and time the candidate should complete the test by.");
  }
  await storeCompleteBy(candidateId, completeBy);
  const mail = await sendInviteMail({ candidateId, completeBy });
  redirect(
    mail.status === "sent"
      ? `/console/candidates/${candidateId}?mail=sent`
      : `/console/candidates/${candidateId}`,
  );
}

async function storeCompleteBy(candidateId: string, completeBy: string) {
  const completeByDate = parseCompleteBy(completeBy);
  if (!completeByDate) {
    throw new Error("Enter a valid date and time the candidate should complete the test by.");
  }
  const invite = await prisma.invite.findFirst({
    where: { candidateId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!invite) throw new Error("Invite this candidate first.");
  await prisma.invite.update({
    where: { id: invite.id },
    data: { completeBy: completeByDate },
  });
}

export async function saveInviteCompleteBy(formData: FormData) {
  const staff = await requireStaff("invite");
  const candidateId = String(formData.get("candidateId") ?? "");
  const completeBy = String(formData.get("completeBy") ?? "").trim();
  if (!candidateId || !completeBy) {
    throw new Error("Set the date and time the candidate should complete the test by.");
  }
  await storeCompleteBy(candidateId, completeBy);
  await audit({
    actorId: staff.userId,
    action: "UPDATE_INVITE_COMPLETE_BY",
    entity: "Candidate",
    entityId: candidateId,
    metadata: { completeBy },
  });
  redirect(`/console/candidates/${candidateId}?saved=completeBy`);
}

async function sendInviteMail({
  candidateId,
  completeBy,
}: {
  candidateId: string;
  completeBy: string;
}) {
  const candidate = await prisma.candidate.findUnique({
    where: { id: candidateId },
    include: {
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
  const invite = candidate?.invites[0];
  if (!candidate || !invite) {
    throw new Error("Invite this candidate first.");
  }
  const testLink = `${appUrl(await headers())}/a/${invite.token}`;
  const roleLabel = invite.assessmentVersion.assessment.roleVersion.role.name;
  const track =
    (candidate.trackCode
      ? await prisma.assessmentTrack.findUnique({
          where: { code: candidate.trackCode },
          select: { roleName: true },
        })
      : null) ?? (await findTrackForRoleLabel(prisma, roleLabel));
  const fields = {
    candidateName: candidate.name,
    roleName: roleNameForMail(roleLabel, track?.roleName),
    testLink,
    completeBy: formatCompleteBy(completeBy),
    duration: formatDuration(invite.assessmentVersion.assessment.durationMin),
  };
  try {
    await sendMail({
      to: candidate.email,
      subject: inviteEmailSubject(fields.roleName),
      text: inviteEmailText(fields),
      html: inviteEmailHtml(fields),
    });
    await prisma.invite.update({
      where: { id: invite.id },
      data: { emailSentAt: new Date() },
    });
    return { status: "sent" as const };
  } catch (error) {
    console.error("Invitation email was not sent.", error);
    return { status: "failed" as const };
  }
}

export async function startAttempt(token: string) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { candidate: true, attempts: true },
  });
  if (!invite) throw new Error("This assessment link is not valid.");

  const existing = invite.attempts[0];
  if (existing?.status !== "SUBMITTED" && isInviteExpired(invite.completeBy)) {
    redirect(`/a/${token}`);
  }
  if (existing?.status === "SUBMITTED") {
    await setCandidateSession({
      type: "candidate",
      candidateId: invite.candidateId,
      inviteToken: token,
      attemptId: existing.id,
    });
    redirect(`/a/${token}/done`);
  }

  const attempt =
    existing ??
    (await prisma.attempt.create({
      data: {
        candidateId: invite.candidateId,
        assessmentVersionId: invite.assessmentVersionId,
        inviteId: invite.id,
        status: "IN_PROGRESS",
      },
    }));

  await prisma.candidate.update({
    where: { id: invite.candidateId },
    data: { status: "IN_PROGRESS" },
  });
  await setCandidateSession({
    type: "candidate",
    candidateId: invite.candidateId,
    inviteToken: token,
    attemptId: attempt.id,
  });
  await audit({
    action: "START_ATTEMPT",
    entity: "Attempt",
    entityId: attempt.id,
    metadata: { candidateId: invite.candidateId },
  });
  try {
    const { copyCandidateDriveFiles, lockExpiredCandidateFiles } = await import("@/lib/onedrive");
    await copyCandidateDriveFiles(attempt.id);
    await lockExpiredCandidateFiles(attempt.id);
  } catch (error) {
    console.error("OneDrive file could not be prepared.", error);
  }
  redirect(`/a/${token}/paper`);
}

export async function submitAttempt(token: string) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: {
      attempts: { include: { responses: true } },
      assessmentVersion: { include: { tasks: true } },
    },
  });
  const attempt = invite?.attempts[0];
  if (!invite || !attempt) throw new Error("Attempt not found.");
  if (attempt.status !== "SUBMITTED" && isInviteExpired(invite.completeBy)) {
    redirect(`/a/${token}`);
  }
  if (attempt.status === "SUBMITTED") {
    try {
      const { lockCandidateDriveFiles } = await import("@/lib/onedrive");
      await lockCandidateDriveFiles(attempt.id);
    } catch (error) {
      console.error("OneDrive file could not be locked.", error);
    }
    redirect(`/a/${token}/done`);
  }

  await prisma.attempt.update({
    where: { id: attempt.id },
    data: { status: "SUBMITTED", submittedAt: new Date() },
  });
  try {
    const { lockCandidateDriveFiles } = await import("@/lib/onedrive");
    await lockCandidateDriveFiles(attempt.id);
  } catch (error) {
    console.error("OneDrive file could not be locked.", error);
  }
  await prisma.candidate.update({
    where: { id: invite.candidateId },
    data: { status: "COMPLETED" },
  });
  await refreshTestScore(prisma, attempt.id);
  const { generateInterviewFollowUps } = await import("@/lib/interview-setup");
  await generateInterviewFollowUps(prisma, attempt.id);
  await audit({
    action: "SUBMIT_ATTEMPT",
    entity: "Attempt",
    entityId: attempt.id,
  });
  try {
    const admin = await prisma.user.findFirst({
      where: { role: "ADMIN", active: true },
      orderBy: { createdAt: "asc" },
    });
    if (admin) {
      const draft = await saveClaudeDraft(attempt.id, admin.id);
      await audit({
        actorId: admin.id,
        action: "AUTO_EVALUATION",
        entity: "Attempt",
        entityId: attempt.id,
        metadata: { overall: draft.overall },
      });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Claude could not score this test.");
  }
  redirect(`/a/${token}/done`);
}

export async function runAutoEvaluation(formData: FormData) {
  const staff = await requireStaff("score");
  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const back = `/console/candidates/${candidateId}`;
  try {
    const draft = await saveClaudeDraft(attemptId, staff.userId);
    await audit({
      actorId: staff.userId,
      action: "AUTO_EVALUATION",
      entity: "Attempt",
      entityId: attemptId,
      metadata: { overall: draft.overall },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Claude could not score this test.";
    redirect(`${back}?auto=${encodeURIComponent(message.slice(0, 180))}`);
  }
  redirect(`${back}?auto=ok`);
}

export async function saveEvaluation(formData: FormData) {
  const staff = await requireStaff("score");

  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: {
      assessmentVersion: {
        include: {
          assessment: {
            include: { roleVersion: { include: { competencies: true } } },
          },
        },
      },
    },
  });
  if (!attempt) throw new Error("Attempt not found.");

  const competencies =
    attempt.assessmentVersion.assessment.roleVersion.competencies;
  const ratings: { weight: number; score: number }[] = [];

  for (const competency of competencies) {
    const score = Number(formData.get(`score-${competency.id}`));
    const rationale = String(formData.get(`rationale-${competency.id}`) ?? "");
    if (!score || score < 1 || score > 5) {
      throw new Error(`Give ${competency.name} a score from 1 to 5.`);
    }
    ratings.push({ weight: competency.weight, score });
    await prisma.humanEvaluation.upsert({
      where: {
        attemptId_competencyId: {
          attemptId,
          competencyId: competency.id,
        },
      },
      create: {
        attemptId,
        competencyId: competency.id,
        score,
        rationale,
        evaluatorId: staff.userId,
      },
      update: {
        score,
        rationale,
        evaluatorId: staff.userId,
      },
    });
  }

  const overall = weightedScore(ratings);
  await prisma.attempt.update({
    where: { id: attemptId },
    data: { overallScore: overall },
  });
  await prisma.candidate.update({
    where: { id: candidateId },
    data: { status: "REVIEWED" },
  });
  await audit({
    actorId: staff.userId,
    action: "SAVE_EVALUATION",
    entity: "Attempt",
    entityId: attemptId,
    metadata: { overall },
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function saveInterview(formData: FormData) {
  const staff = await requireStaff("interview");
  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const notes = String(formData.get("notes") ?? "");
  const probesUsed = String(formData.get("probesUsed") ?? "");
  await prisma.interview.upsert({
    where: { attemptId },
    create: {
      attemptId,
      notes,
      probesUsed,
      interviewerId: staff.userId,
    },
    update: { notes, probesUsed, interviewerId: staff.userId },
  });
  const gateCount = Number(formData.get("gateCount") ?? 0);
  if (gateCount > 0) {
    await writeGateReviews(formData, staff.userId, ["PASS", "CONCERN", "FAIL"]);
  }
  await audit({
    actorId: staff.userId,
    action: "SAVE_INTERVIEW",
    entity: "Attempt",
    entityId: attemptId,
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function saveTaskMarks(formData: FormData) {
  const staff = await requireStaff("score");
  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    select: { assessmentVersionId: true },
  });
  if (!attempt) throw new Error("Attempt not found.");
  const taskIds = formData.getAll("taskId").map(String);
  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds }, assessmentVersionId: attempt.assessmentVersionId },
    select: { id: true },
  });
  for (const task of tasks) {
    const raw = String(formData.get(`mark-${task.id}`) ?? "");
    if (!["1", "0.5", "0"].includes(raw)) continue;
    const mark = Number(raw);
    await prisma.taskMark.upsert({
      where: { attemptId_taskId: { attemptId, taskId: task.id } },
      create: { attemptId, taskId: task.id, mark, evaluatorId: staff.userId },
      update: { mark, evaluatorId: staff.userId },
    });
  }
  const totals = await refreshTestScore(prisma, attemptId);
  await audit({
    actorId: staff.userId,
    action: "SAVE_TASK_MARKS",
    entity: "Attempt",
    entityId: attemptId,
    metadata: { points: totals?.points, total: totals?.total, toMark: totals?.toMark },
  });
  redirect(`/console/candidates/${candidateId}`);
}

async function writeGateReviews(formData: FormData, reviewerId: string, allowed: string[]) {
  const attemptId = String(formData.get("attemptId") ?? "");
  const count = Number(formData.get("gateCount") ?? 0);
  for (let index = 0; index < count; index += 1) {
    const gate = String(formData.get(`gate-name-${index}`) ?? "").trim();
    const status = String(formData.get(`gate-status-${index}`) ?? "");
    const note = String(formData.get(`gate-note-${index}`) ?? "").trim();
    if (!gate || !allowed.includes(status)) continue;
    await prisma.gateReview.upsert({
      where: { attemptId_gate: { attemptId, gate } },
      create: { attemptId, gate, status, note, reviewerId },
      update: { status, note, reviewerId },
    });
  }
  return attemptId;
}

export async function saveGateReviews(formData: FormData) {
  const staff = await requireStaff("score");
  const candidateId = String(formData.get("candidateId") ?? "");
  const attemptId = await writeGateReviews(formData, staff.userId, [
    "PASS",
    "CONCERN",
    "FAIL",
    "INTERVIEW",
  ]);
  await audit({
    actorId: staff.userId,
    action: "SAVE_GATE_REVIEWS",
    entity: "Attempt",
    entityId: attemptId,
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function saveInterviewGates(formData: FormData) {
  const staff = await requireStaff("interview");
  const candidateId = String(formData.get("candidateId") ?? "");
  const attemptId = await writeGateReviews(formData, staff.userId, ["PASS", "CONCERN", "FAIL"]);
  await audit({
    actorId: staff.userId,
    action: "SAVE_INTERVIEW_GATES",
    entity: "Attempt",
    entityId: attemptId,
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function saveUncertainties(formData: FormData) {
  const staff = await requireStaff("score");
  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const uncertainties = String(formData.get("uncertainties") ?? "").trim();
  await prisma.attempt.update({
    where: { id: attemptId },
    data: { uncertainties },
  });
  const { generateInterviewFollowUps } = await import("@/lib/interview-setup");
  await generateInterviewFollowUps(prisma, attemptId);
  await audit({
    actorId: staff.userId,
    action: "SAVE_UNCERTAINTIES",
    entity: "Attempt",
    entityId: attemptId,
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function recordDecision(formData: FormData) {
  const staff = await requireStaff("decide");
  const attemptId = String(formData.get("attemptId") ?? "");
  const candidateId = String(formData.get("candidateId") ?? "");
  const submittedOutcome = String(formData.get("outcome") ?? "");
  const strongHire = submittedOutcome === "STRONG_HIRE";
  const outcome = strongHire ? "HIRE" : submittedOutcome;
  const rationale = String(formData.get("rationale") ?? "").trim();
  if (!outcome || !rationale) {
    throw new Error("Choose an outcome and add a short reason.");
  }
  if (!["HIRE", "HOLD", "NO_HIRE"].includes(outcome)) {
    throw new Error("Choose Hire, Hold, or No Hire.");
  }
  if (!candidateId) {
    throw new Error("Choose a candidate.");
  }
  if (!attemptId) {
    const candidate = await prisma.candidate.findUnique({ where: { id: candidateId } });
    if (!candidate?.trackCode) {
      throw new Error("This decision needs the candidate’s submitted test.");
    }
  }
  await prisma.decision.create({
    data: {
      candidateId,
      attemptId: attemptId || null,
      outcome,
      legacyOutcome: strongHire ? submittedOutcome : "",
      rationale,
      decidedById: staff.userId,
    },
  });
  await prisma.candidate.update({
    where: { id: candidateId },
    data: { status: "DECIDED" },
  });
  await audit({
    actorId: staff.userId,
    action: "RECORD_DECISION",
    entity: "Candidate",
    entityId: candidateId,
    metadata: { outcome },
  });
  redirect(`/console/candidates/${candidateId}`);
}

export async function createStaff(formData: FormData) {
  const staff = await requireStaff("manageStaff");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "") as StaffRole;
  if (!name || !email || password.length < 8) {
    throw new Error("Name, email and a password of at least 8 characters are required.");
  }
  if (!STAFF_ROLES.includes(role)) {
    throw new Error("Choose a staff role.");
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new Error("That email already has a staff account.");
  }
  await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role,
    },
  });
  await audit({
    actorId: staff.userId,
    action: "CREATE_STAFF",
    entity: "User",
    entityId: email,
    metadata: { role },
  });
  redirect("/console/staff");
}

export async function updateStaff(formData: FormData) {
  const staff = await requireStaff("manageStaff");
  const userId = String(formData.get("userId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "") as StaffRole;
  const active = formData.get("active") === "on";
  if (!userId || !name || !email) {
    throw new Error("Name and email are required.");
  }
  if (!STAFF_ROLES.includes(role)) {
    throw new Error("Choose a staff role.");
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("Staff user not found.");

  const taken = await prisma.user.findUnique({ where: { email } });
  if (taken && taken.id !== userId) {
    throw new Error("That email already has a staff account.");
  }

  if (userId === staff.userId && !active) {
    throw new Error("You cannot deactivate your own account.");
  }
  if (user.role === "ADMIN" && (role !== "ADMIN" || !active)) {
    const otherAdmins = await prisma.user.count({
      where: { role: "ADMIN", active: true, id: { not: userId } },
    });
    if (otherAdmins === 0) {
      throw new Error("Keep at least one active admin.");
    }
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      name,
      email,
      role,
      active,
      ...(password.length >= 8
        ? { passwordHash: await bcrypt.hash(password, 10) }
        : {}),
    },
  });
  await audit({
    actorId: staff.userId,
    action: "UPDATE_STAFF",
    entity: "User",
    entityId: userId,
    metadata: { role, active },
  });
  redirect("/console/staff");
}

export async function deleteStaff(formData: FormData) {
  const staff = await requireStaff("manageStaff");
  const userId = String(formData.get("userId") ?? "");
  if (!userId) throw new Error("Staff user not found.");
  if (userId === staff.userId) {
    throw new Error("You cannot delete your own account.");
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      _count: { select: { evaluations: true, interviews: true, decisions: true } },
    },
  });
  if (!user) throw new Error("Staff user not found.");
  if (user.role === "ADMIN") {
    const otherAdmins = await prisma.user.count({
      where: { role: "ADMIN", active: true, id: { not: userId } },
    });
    if (otherAdmins === 0) {
      throw new Error("Keep at least one active admin.");
    }
  }

  const hasHistory =
    user._count.evaluations + user._count.interviews + user._count.decisions > 0;
  if (hasHistory) {
    await prisma.user.update({
      where: { id: userId },
      data: { active: false },
    });
    await audit({
      actorId: staff.userId,
      action: "DEACTIVATE_STAFF",
      entity: "User",
      entityId: userId,
    });
  } else {
    await prisma.auditEvent.updateMany({
      where: { actorId: userId },
      data: { actorId: null },
    });
    await prisma.user.delete({ where: { id: userId } });
    await audit({
      actorId: staff.userId,
      action: "DELETE_STAFF",
      entity: "User",
      entityId: userId,
    });
  }
  redirect("/console/staff");
}
