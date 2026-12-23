"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/access";
import { cloneAssessmentVersion, getOrCreateDraft } from "@/lib/versioning";
import { createBlankPaper, createNamedPaper, designerUrl } from "@/lib/papers";
import { ensureDefaultRounds } from "@/lib/interview-setup";
import { trackRoleLabel } from "@/lib/assemble";
import { parseChoices } from "@/lib/question-shape";
import { optionsJsonFor } from "@/lib/question-sheet";

async function staffOrLogin() {
  return requireStaff("editAssessment");
}

function field(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

function backToDesigner(formData: FormData, paperId?: string, extra?: string) {
  const trackCode = field(formData, "trackCode");
  const paper = paperId || field(formData, "paperId") || field(formData, "assessmentId");
  const returnTo = field(formData, "returnTo");
  if (returnTo.startsWith("/console/")) return returnTo;
  if (trackCode) return designerUrl(trackCode, paper, extra);
  if (paper) return `/console/assessment?paper=${encodeURIComponent(paper)}${extra ? `&saved=${encodeURIComponent(extra)}` : ""}`;
  return "/console/library";
}

export async function createRolePaper(formData: FormData) {
  const staff = await staffOrLogin();
  const trackCode = field(formData, "trackCode");
  const title = field(formData, "title");
  if (!trackCode) throw new Error("Choose a role first.");
  const { assessment } = await createNamedPaper(prisma, trackCode, title);
  await audit({
    actorId: staff.userId,
    action: "CREATE_PAPER",
    entity: "Assessment",
    entityId: assessment.id,
    metadata: { trackCode, title: assessment.name },
  });
  redirect(
    `/console/library/questions/role/${encodeURIComponent(trackCode)}?saved=` +
      encodeURIComponent("Assessment added. Open it to add or edit tasks, then publish."),
  );
}

export async function deleteRolePaper(formData: FormData) {
  const staff = await staffOrLogin();
  const paperId = field(formData, "paperId");
  const trackCode = field(formData, "trackCode");
  const returnTo = field(formData, "returnTo");
  const back =
    returnTo === "/console/library"
      ? "/console/library"
      : trackCode
        ? `/console/library/questions/role/${encodeURIComponent(trackCode)}`
        : "/console/library";
  const paper = await prisma.assessment.findUnique({
    where: { id: paperId },
    include: {
      roleVersion: { select: { role: { select: { name: true } } } },
      versions: {
        include: {
          invites: { select: { id: true }, take: 1 },
          attempts: { select: { id: true }, take: 1 },
          tasks: { select: { id: true, sourceId: true, responses: { select: { id: true }, take: 1 } } },
        },
      },
    },
  });
  if (!paper) {
    redirect(`${back}?error=` + encodeURIComponent("That assessment was not found."));
  }
  const used = paper.versions.some(
    (version) =>
      version.invites.length > 0 ||
      version.attempts.length > 0 ||
      version.tasks.some((task) => task.responses.length > 0),
  );
  const sourceIds = [
    ...new Set(
      paper.versions.flatMap((version) => version.tasks.map((task) => task.sourceId.trim()).filter(Boolean)),
    ),
  ];
  if (trackCode && sourceIds.length > 0) {
    const track = await prisma.assessmentTrack.findUnique({
      where: { code: trackCode },
      select: { id: true },
    });
    if (track) {
      await prisma.bankItem.deleteMany({
        where: { trackId: track.id, sourceId: { in: sourceIds } },
      });
    }
  }
  if (used) {
    await prisma.assessment.update({
      where: { id: paper.id },
      data: { status: "ARCHIVED" },
    });
  } else {
    const versionIds = paper.versions.map((version) => version.id);
    const taskIds = paper.versions.flatMap((version) => version.tasks.map((task) => task.id));
    if (taskIds.length > 0) {
      await prisma.taskMark.deleteMany({ where: { taskId: { in: taskIds } } });
      await prisma.taskKey.deleteMany({ where: { taskId: { in: taskIds } } });
      await prisma.task.deleteMany({ where: { id: { in: taskIds } } });
    }
    if (versionIds.length > 0) {
      await prisma.assessmentVersion.deleteMany({ where: { id: { in: versionIds } } });
    }
    await prisma.assessment.delete({ where: { id: paper.id } });
  }
  await audit({
    actorId: staff.userId,
    action: "DELETE_PAPER",
    entity: "Assessment",
    entityId: paper.id,
    metadata: { name: paper.name, archived: used },
  });
  if (trackCode) {
    const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
    if (track) await ensureDefaultRounds(prisma, track.id);
  } else {
    const tracks = await prisma.assessmentTrack.findMany({ where: { status: "ACTIVE" } });
    const track = tracks.find((item) => trackRoleLabel(item) === paper.roleVersion.role.name);
    if (track) await ensureDefaultRounds(prisma, track.id);
  }
  redirect(`${back}?saved=` + encodeURIComponent("Assessment deleted."));
}

export async function createCustomBlankPaper(formData: FormData) {
  const staff = await staffOrLogin();
  const title = field(formData, "title");
  const assessment = await createBlankPaper(prisma, title);
  await audit({
    actorId: staff.userId,
    action: "CREATE_BLANK_PAPER",
    entity: "Assessment",
    entityId: assessment.id,
    metadata: { title: assessment.name },
  });
  redirect(designerUrl(undefined, assessment.id, "created"));
}

export async function startTemplateDraft(formData: FormData) {
  const staff = await staffOrLogin();
  const assessmentId = field(formData, "assessmentId");
  const draft = await getOrCreateDraft(assessmentId);
  await audit({
    actorId: staff.userId,
    action: "START_DRAFT",
    entity: "AssessmentVersion",
    entityId: draft.id,
  });
  redirect(backToDesigner(formData, assessmentId, "draft"));
}

export async function publishDraft(formData: FormData) {
  const staff = await staffOrLogin();
  const versionId = field(formData, "versionId");
  const version = await prisma.assessmentVersion.findUnique({
    where: { id: versionId },
    include: { tasks: true },
  });
  if (!version || version.status !== "DRAFT") {
    redirect(backToDesigner(formData, version?.assessmentId, "not-draft"));
  }
  if (version.tasks.length === 0) {
    redirect(backToDesigner(formData, version.assessmentId, "need-questions"));
  }

  await prisma.assessmentVersion.updateMany({
    where: { assessmentId: version.assessmentId, status: "PUBLISHED" },
    data: { status: "ARCHIVED" },
  });
  await prisma.assessmentVersion.update({
    where: { id: versionId },
    data: { status: "PUBLISHED", publishedAt: new Date() },
  });
  await audit({
    actorId: staff.userId,
    action: "PUBLISH_ASSESSMENT",
    entity: "AssessmentVersion",
    entityId: versionId,
  });
  revalidatePath("/console/assessment");
  revalidatePath("/console/candidates/new");
  redirect(backToDesigner(formData, version.assessmentId, "published"));
}

export async function saveVersionCopy(formData: FormData) {
  const staff = await staffOrLogin();
  const versionId = field(formData, "versionId");
  const version = await prisma.assessmentVersion.findUnique({ where: { id: versionId } });
  if (!version || (version.status !== "DRAFT" && version.status !== "PRIVATE")) {
    throw new Error("This version is locked.");
  }
  await prisma.assessmentVersion.update({
    where: { id: versionId },
    data: {
      instructions: field(formData, "instructions"),
      aiPolicy: field(formData, "aiPolicy"),
    },
  });
  const title = field(formData, "title");
  await prisma.assessment.update({
    where: { id: version.assessmentId },
    data: {
      name: title || undefined,
      durationMin: Math.min(
        Math.max(Number(formData.get("durationMin") || 60) || 60, 10),
        120,
      ),
    },
  });
  await audit({
    actorId: staff.userId,
    action: "SAVE_ASSESSMENT_COPY",
    entity: "AssessmentVersion",
    entityId: versionId,
  });
  revalidatePath("/console/assessment");
  redirect(backToDesigner(formData, version.assessmentId, "saved"));
}

export async function saveTask(formData: FormData) {
  const staff = await staffOrLogin();
  const taskId = field(formData, "taskId");
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { assessmentVersion: true },
  });
  if (!task) throw new Error("Task not found.");
  if (
    task.assessmentVersion.status !== "DRAFT" &&
    task.assessmentVersion.status !== "PRIVATE"
  ) {
    throw new Error("Publish a new version if you need to change the shared paper.");
  }

  const responseType = field(formData, "responseType") || task.responseType || "SHORT";
  const options = String(formData.get("options") ?? "");
  const choices = parseChoices(options);
  await prisma.task.update({
    where: { id: taskId },
    data: {
      title: field(formData, "title") || "Untitled question",
      family: field(formData, "family") || (responseType === "PRACTICAL" ? "CUSTOM" : "Q"),
      instructions: field(formData, "instructions"),
      referenceMaterial: field(formData, "referenceMaterial"),
      evidenceNotes: field(formData, "evidenceNotes"),
      timeLimitMin: Number(formData.get("timeLimitMin") || 0) || null,
      aiAllowed: formData.get("aiAllowed") === "on",
      searchAllowed: formData.get("aiAllowed") === "on",
      responseType,
      optionsJson: optionsJsonFor(responseType, options, choices),
    },
  });
  await audit({
    actorId: staff.userId,
    action: "SAVE_TASK",
    entity: "Task",
    entityId: taskId,
  });

  const candidateId = field(formData, "candidateId");
  redirect(
    candidateId
      ? `/console/candidates/${candidateId}/tasks`
      : backToDesigner(formData, field(formData, "paperId")),
  );
}

export async function createTask(formData: FormData) {
  const staff = await staffOrLogin();
  const versionId = field(formData, "versionId");
  const candidateId = field(formData, "candidateId");
  const version = await prisma.assessmentVersion.findUnique({
    where: { id: versionId },
    include: { tasks: true },
  });
  if (!version || (version.status !== "DRAFT" && version.status !== "PRIVATE")) {
    throw new Error("This version is locked.");
  }
  const nextSequence =
    version.tasks.reduce((max, task) => Math.max(max, task.sequence), 0) + 1;
  const responseType = field(formData, "responseType") || "SHORT";
  const options = String(formData.get("options") ?? "");
  const choices = parseChoices(options);
  const task = await prisma.task.create({
    data: {
      assessmentVersionId: versionId,
      sequence: nextSequence,
      family: field(formData, "family") || (responseType === "PRACTICAL" ? "CUSTOM" : "Q"),
      title: field(formData, "title") || "New question",
      instructions: field(formData, "instructions") || "Write the candidate instructions.",
      referenceMaterial: field(formData, "referenceMaterial"),
      evidenceNotes: field(formData, "evidenceNotes"),
      timeLimitMin: Number(formData.get("timeLimitMin") || 15) || 15,
      aiAllowed: formData.get("aiAllowed") === "on",
      searchAllowed: formData.get("aiAllowed") === "on",
      responseType,
      optionsJson: optionsJsonFor(responseType, options, choices),
      module: "ROLE",
    },
  });
  await audit({
    actorId: staff.userId,
    action: "CREATE_TASK",
    entity: "Task",
    entityId: task.id,
  });
  redirect(
    candidateId
      ? `/console/candidates/${candidateId}/tasks/${task.id}`
      : backToDesigner(formData, version.assessmentId),
  );
}

export async function deleteTask(formData: FormData) {
  const staff = await staffOrLogin();
  const taskId = field(formData, "taskId");
  const candidateId = field(formData, "candidateId");
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { assessmentVersion: true },
  });
  if (!task) throw new Error("Task not found.");
  if (
    task.assessmentVersion.status !== "DRAFT" &&
    task.assessmentVersion.status !== "PRIVATE"
  ) {
    throw new Error("This version is locked.");
  }
  const versionId = task.assessmentVersionId;
  await prisma.task.delete({ where: { id: taskId } });
  const remaining = await prisma.task.findMany({
    where: { assessmentVersionId: versionId },
    orderBy: { sequence: "asc" },
  });
  for (const [index, item] of remaining.entries()) {
    await prisma.task.update({
      where: { id: item.id },
      data: { sequence: index + 1 },
    });
  }
  await audit({
    actorId: staff.userId,
    action: "DELETE_TASK",
    entity: "Task",
    entityId: taskId,
  });
  redirect(
    candidateId
      ? `/console/candidates/${candidateId}/tasks`
      : backToDesigner(formData, task.assessmentVersion.assessmentId),
  );
}

export async function customizeCandidatePaper(candidateId: string) {
  const staff = await staffOrLogin();
  const candidate = await prisma.candidate.findUnique({
    where: { id: candidateId },
    include: {
      invites: { orderBy: { createdAt: "desc" }, take: 1 },
      attempts: { orderBy: { startedAt: "desc" }, take: 1 },
    },
  });
  const invite = candidate?.invites[0];
  if (!candidate || !invite) throw new Error("Invite this candidate first.");
  if (candidate.attempts[0]?.status === "SUBMITTED") {
    throw new Error("This paper is locked because the candidate already submitted.");
  }
  if (candidate.attempts.length > 0) {
    throw new Error("This candidate has already started. Customize before they begin.");
  }

  const current = await prisma.assessmentVersion.findUnique({
    where: { id: invite.assessmentVersionId },
  });
  if (current?.status === "PRIVATE") {
    redirect(`/console/candidates/${candidateId}/tasks`);
  }

  const privateVersion = await cloneAssessmentVersion(
    invite.assessmentVersionId,
    "PRIVATE",
  );
  await prisma.invite.update({
    where: { id: invite.id },
    data: { assessmentVersionId: privateVersion.id },
  });
  await audit({
    actorId: staff.userId,
    action: "CUSTOMIZE_CANDIDATE_PAPER",
    entity: "Candidate",
    entityId: candidateId,
    metadata: { versionId: privateVersion.id },
  });
  redirect(`/console/candidates/${candidateId}/tasks`);
}
