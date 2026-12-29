import type { BankItem, PrismaClient } from "@prisma/client";
import { TEST_DURATION_MIN } from "./invite-email";
import { paperMinuteSplit } from "./test-minutes";
import { taskOnlyMaterial } from "./briefing-text";
import { parseBriefingFiles, parseFileLinks, serializeBriefingFiles, serializeFileLinks } from "./briefing-files";

export { clampTestMinutes, parseTestMinutes, paperMinuteSplit } from "./test-minutes";

function targetDifficulty(level: string) {
  const text = level.toLowerCase();
  if (text.includes("manager")) return 4;
  if (text.includes("fresher") || text.includes("jr")) return 2;
  return 3;
}

function itemMinutes(item: { timeLimitMin?: number | null; responseType?: string | null }) {
  if (item.timeLimitMin && item.timeLimitMin > 0) return item.timeLimitMin;
  if (item.responseType === "PRACTICAL") return 8;
  if (item.responseType === "SHORT") return 3;
  return 2;
}

/** Keep pack order. Include every gate. Fill remaining minutes with later tasks. */
export function fitAssessmentTasks<T extends { isGate: boolean; timeLimitMin: number | null; responseType: string }>(
  tasks: T[],
  maxMinutes: number,
) {
  const budget = Math.max(1, maxMinutes);
  const chosen: T[] = [];
  const skipped: T[] = [];
  let used = 0;
  for (const task of tasks) {
    const mins = itemMinutes(task);
    if (task.isGate || chosen.length === 0 || used + mins <= budget) {
      chosen.push(task);
      used += mins;
    } else {
      skipped.push(task);
    }
  }
  for (const task of skipped) {
    if (!task.isGate || chosen.includes(task)) continue;
    chosen.push(task);
  }
  return chosen;
}

function pickUntilMinutes(items: BankItem[], maxMinutes: number, exposed: Set<string>) {
  const groups = new Set<string>();
  const chosen: BankItem[] = [];
  let used = 0;
  function take(skipExposed: boolean) {
    for (const item of items) {
      if (used >= maxMinutes) return;
      if (item.status !== "APPROVED") continue;
      if (chosen.some((picked) => picked.sourceId === item.sourceId)) continue;
      if (skipExposed && exposed.has(item.sourceId)) continue;
      if (item.equivalentGroup && groups.has(item.equivalentGroup)) continue;
      const mins = itemMinutes(item);
      if (chosen.length > 0 && used + mins > maxMinutes) continue;
      if (item.equivalentGroup) groups.add(item.equivalentGroup);
      chosen.push(item);
      used += mins;
    }
  }
  take(true);
  take(false);
  return chosen;
}

function byDifficulty(items: BankItem[], level: string) {
  const target = targetDifficulty(level);
  return [...items].sort((a, b) => {
    const left = Math.abs((Number(a.difficulty) || 3) - target);
    const right = Math.abs((Number(b.difficulty) || 3) - target);
    return left - right || a.sourceId.localeCompare(b.sourceId);
  });
}

export function planTrackItems(
  track: { id: string; code: string; level: string; durationMin?: number },
  items: BankItem[],
  exposed: Set<string>,
) {
  const split = paperMinuteSplit(track.durationMin ?? TEST_DURATION_MIN);
  const approved = items.filter((item) => item.status === "APPROVED");
  const aptitudePool = byDifficulty(
    approved.filter((item) => item.module === "COMMON_APTITUDE"),
    track.level,
  );
  const aptitudeUploaded = aptitudePool.filter((item) => item.bank === "UPLOAD");
  const aptitudePreferred = aptitudePool.filter(
    (item) => item.bank === "OBJECTIVE" && !item.title.toLowerCase().includes("novel"),
  );
  const aptitudeSource =
    aptitudeUploaded.length > 0
      ? aptitudeUploaded
      : aptitudePreferred.length > 0
        ? aptitudePreferred
        : aptitudePool;
  const aptitude = pickUntilMinutes(aptitudeSource, split.aptitude, exposed);
  const problemSolvingPool = byDifficulty(
    approved.filter((item) => item.module === "COMMON_PROBLEM_SOLVING"),
    track.level,
  );
  const problemSolvingUploaded = problemSolvingPool.filter((item) => item.bank === "UPLOAD");
  const problemSolvingSource =
    problemSolvingUploaded.length > 0 ? problemSolvingUploaded : problemSolvingPool;
  const problemSolving = pickUntilMinutes(problemSolvingSource, split.problemSolving, exposed);
  const rolePool = approved.filter((item) => item.module === "ROLE" && item.trackId === track.id);
  const uploaded = rolePool
    .filter((item) => item.bank === "UPLOAD")
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  const roleSource = uploaded.length > 0 ? uploaded : byDifficulty(rolePool, track.level);
  const role = pickUntilMinutes(roleSource, split.role, exposed);
  return {
    duration: split.duration,
    aptitudeMin: split.aptitude,
    problemSolvingMin: split.problemSolving,
    roleMin: split.role,
    aptitude,
    problemSolving,
    role,
  };
}

export function trackRoleLabel(track: { roleName: string; level: string }) {
  return `${track.roleName} — ${track.level}`;
}

export async function assessmentNameTaken(
  prisma: PrismaClient,
  track: { roleName: string; level: string },
  paperName: string,
) {
  const name = paperName.trim().toLowerCase();
  if (!name) return false;
  const papers = await prisma.assessment.findMany({
    where: {
      status: { not: "ARCHIVED" },
      roleVersion: { role: { name: trackRoleLabel(track) } },
    },
    select: { name: true },
  });
  return papers.some((paper) => paper.name.trim().toLowerCase() === name);
}

function roleKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function sameRoleLevel(
  left: { roleName: string; level: string },
  right: { roleName: string; level: string },
) {
  return roleKey(left.roleName) === roleKey(right.roleName) && roleKey(left.level) === roleKey(right.level);
}

export function isPlaceholderRoleCode(code: string) {
  const value = code.trim();
  return /^<[^>]+>$/.test(value) || /^role_code$/i.test(value);
}

export async function findActiveRoleByNameLevel(
  prisma: PrismaClient,
  roleName: string,
  level: string,
  exceptCode = "",
) {
  const tracks = await prisma.assessmentTrack.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, code: true, roleName: true, level: true },
  });
  return (
    tracks.find(
      (track) => track.code !== exceptCode && sameRoleLevel(track, { roleName, level }),
    ) ?? null
  );
}

export async function ensureRoleVersionForTrack(
  prisma: PrismaClient,
  track: {
    roleName: string;
    level: string;
    parentProfile: string;
    competencies: string;
  },
) {
  const roleLabel = trackRoleLabel(track);
  let roleRecord = await prisma.role.findFirst({ where: { name: roleLabel } });
  if (!roleRecord) {
    roleRecord = await prisma.role.create({
      data: {
        name: roleLabel,
        purpose: track.parentProfile || track.roleName,
        status: "ACTIVE",
      },
    });
  }

  let roleVersion = await prisma.roleVersion.findFirst({
    where: { roleId: roleRecord.id, status: "PUBLISHED" },
    include: { competencies: true },
    orderBy: { version: "desc" },
  });
  if (!roleVersion) {
    roleVersion = await prisma.roleVersion.create({
      data: {
        roleId: roleRecord.id,
        version: 1,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      include: { competencies: true },
    });
  }
  if (roleVersion.competencies.length === 0) {
    const names = track.competencies
      .split(/[;,]/)
      .map((name) => name.trim())
      .filter(Boolean);
    const list = names.length > 0 ? names : ["Problem solving", "Judgement", "Communication"];
    const weight = Math.round((100 / list.length) * 10) / 10;
    await prisma.competency.createMany({
      data: list.map((name, index) => ({
        roleVersionId: roleVersion!.id,
        name,
        definition: name,
        weight,
        sortOrder: index + 1,
        exceptional: "Clear, accurate evidence with sound judgement.",
        acceptable: "Meets the expected level with manageable gaps.",
        poor: "Incomplete, unsafe, or unsupported response.",
      })),
    });
  }
  return roleVersion;
}

export async function writeItemsAsTasks(
  prisma: PrismaClient,
  versionId: string,
  items: BankItem[],
  email?: string,
  _briefing?: string,
  sourcePaper = "",
) {
  for (const [index, item] of items.entries()) {
    const common = item.module !== "ROLE";
    const task = await prisma.task.create({
      data: {
        assessmentVersionId: versionId,
        sequence: index + 1,
        family: item.responseType === "PRACTICAL" ? "CUSTOM" : "Q",
        title: item.title,
        instructions: item.prompt,
        referenceMaterial: "",
        responseType: item.responseType,
        timeLimitMin: item.timeLimitMin,
        aiAllowed: common ? false : item.aiAllowed,
        searchAllowed: common ? false : item.searchAllowed,
        evidenceNotes: "",
        module: item.module,
        optionsJson: item.optionsJson,
        competencyName: item.competency,
        sourceId: item.sourceId,
        sourcePaper,
        isGate: item.isGate,
        unlockAfterMin: item.unlockAfterMin,
        allowUpload: item.allowUpload,
      },
    });
    await prisma.taskKey.create({
      data: {
        taskId: task.id,
        answerKey: item.answerKey,
        rubric: item.rubric,
        evidence: item.evidence,
      },
    });
    if (email && item.sourceId) {
      await prisma.questionExposure.upsert({
        where: { email_sourceId: { email: email.toLowerCase(), sourceId: item.sourceId } },
        update: {},
        create: { email: email.toLowerCase(), sourceId: item.sourceId },
      });
    }
  }
}

export function trackAssessmentPaperName(track: { roleName: string }) {
  return `${track.roleName} assessment`;
}

export async function publishTrackAssessmentPaper(
  prisma: PrismaClient,
  trackCode: string,
) {
  const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!track || track.status !== "ACTIVE") return null;
  const items = await prisma.bankItem.findMany({
    where: { trackId: track.id, module: "ROLE", status: "APPROVED" },
    orderBy: { sourceId: "asc" },
  });
  if (items.length === 0) return null;

  const roleVersion = await ensureRoleVersionForTrack(prisma, track);
  const name = trackAssessmentPaperName(track);
  let assessment = await prisma.assessment.findFirst({
    where: { roleVersionId: roleVersion.id, name },
  });
  if (!assessment) {
    assessment = await prisma.assessment.create({
      data: {
        roleVersionId: roleVersion.id,
        name,
        durationMin: track.durationMin || TEST_DURATION_MIN,
        briefingFile: track.briefingFile || "",
        hasFile: Boolean(track.briefingFile),
        status: "PUBLISHED",
      },
    });
  } else {
    await prisma.assessment.update({
      where: { id: assessment.id },
      data: {
        durationMin: track.durationMin || TEST_DURATION_MIN,
        briefingFile: track.briefingFile || "",
        hasFile: Boolean(track.briefingFile),
        status: "PUBLISHED",
      },
    });
  }
  const latest = await prisma.assessmentVersion.findFirst({
    where: { assessmentId: assessment.id },
    orderBy: { version: "desc" },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: (latest?.version ?? 0) + 1,
      status: "PUBLISHED",
      publishedAt: new Date(),
      instructions:
        track.parentProfile.trim() ||
        `Complete the assessment for ${track.roleName}. Save as you go. Answer keys are not shown.`,
      aiPolicy: track.aiPolicy || "Follow the permission shown on each task.",
      criticalGates: track.criticalGates,
    },
  });
  await writeItemsAsTasks(prisma, version.id, items, undefined, track.parentProfile, name);
  return version;
}

export async function publishNamedAssessmentPaper(
  prisma: PrismaClient,
  trackCode: string,
  paperName: string,
  sourceIds: string[],
  fileOptions?: { hasFile: boolean; briefingFile?: string; fileLink?: string },
) {
  const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!track || track.status !== "ACTIVE") {
    throw new Error("Choose an active role.");
  }
  const name = paperName.trim();
  if (!name) throw new Error("Give this assessment a name.");
  if (await assessmentNameTaken(prisma, track, name)) {
    throw new Error(`This role already has an assessment named ${name}. Use a different name.`);
  }
  const ids = [...new Set(sourceIds.map((id) => id.trim()).filter(Boolean))];
  const items = await prisma.bankItem.findMany({
    where: {
      trackId: track.id,
      module: "ROLE",
      status: "APPROVED",
      ...(ids.length > 0 ? { sourceId: { in: ids } } : {}),
    },
    orderBy: { sourceId: "asc" },
  });
  if (items.length === 0) {
    throw new Error("That file has no tasks for this assessment.");
  }

  const roleVersion = await ensureRoleVersionForTrack(prisma, track);
  const hasFile = fileOptions ? fileOptions.hasFile : Boolean(track.briefingFile);
  const briefingFile = fileOptions
    ? fileOptions.hasFile
      ? fileOptions.briefingFile ?? ""
      : ""
    : track.briefingFile || "";
  const fileLink = fileOptions?.fileLink?.trim() ?? "";
  const assessment = await prisma.assessment.create({
    data: {
      roleVersionId: roleVersion.id,
      name,
      durationMin: track.durationMin || TEST_DURATION_MIN,
      briefingFile,
      hasFile,
      fileLink,
      status: "PUBLISHED",
    },
  });
  const latest = await prisma.assessmentVersion.findFirst({
    where: { assessmentId: assessment.id },
    orderBy: { version: "desc" },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: (latest?.version ?? 0) + 1,
      status: "PUBLISHED",
      publishedAt: new Date(),
      instructions:
        track.parentProfile.trim() ||
        `Complete ${name}. Save as you go. Answer keys are not shown.`,
      aiPolicy: track.aiPolicy || "Follow the permission shown on each task.",
      criticalGates: track.criticalGates,
    },
  });
  await writeItemsAsTasks(prisma, version.id, items, undefined, track.parentProfile, name);
  return { assessment, version };
}

export async function assembleTrackPaper(
  prisma: PrismaClient,
  trackCode: string,
  email: string,
  minutes?: number,
) {
  const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!track || track.status !== "ACTIVE") {
    throw new Error("Choose an active role and level.");
  }
  const durationMin = paperMinuteSplit(minutes ?? track.durationMin).duration;

  const exposedRows = await prisma.questionExposure.findMany({
    where: { email: email.toLowerCase() },
    select: { sourceId: true },
  });
  const exposed = new Set(exposedRows.map((row) => row.sourceId));
  const items = await prisma.bankItem.findMany({ where: { status: "APPROVED" } });
  const { aptitude, problemSolving, role } = planTrackItems(
    { ...track, durationMin },
    items,
    exposed,
  );

  if (aptitude.length === 0 || problemSolving.length === 0 || role.length === 0) {
    throw new Error("This role does not have approved common and role questions yet.");
  }

  const selected = [...aptitude, ...problemSolving, ...role];
  const roleLabel = trackRoleLabel(track);
  const roleVersion = await ensureRoleVersionForTrack(prisma, track);

  let assessment = await prisma.assessment.findFirst({
    where: { roleVersionId: roleVersion.id, name: roleLabel, durationMin },
  });
  if (!assessment) {
    assessment = await prisma.assessment.create({
      data: {
        roleVersionId: roleVersion.id,
        name: roleLabel,
        durationMin,
        status: "PUBLISHED",
      },
    });
  }
  const latest = await prisma.assessmentVersion.findFirst({
    where: { assessmentId: assessment.id },
    orderBy: { version: "desc" },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: (latest?.version ?? 0) + 1,
      status: "PUBLISHED",
      publishedAt: new Date(),
      instructions: `This assessment has three parts: aptitude and reasoning, problem solving, then tasks for ${roleLabel}. Answer keys are not shown. Save as you go.`,
      aiPolicy: track.aiPolicy || "Follow the permission shown on each task.",
      criticalGates: track.criticalGates,
    },
  });

  await writeItemsAsTasks(prisma, version.id, selected, email);
  return version;
}

export async function assembleSelectedAssessments(
  prisma: PrismaClient,
  versionIds: string[],
  minutes: number,
) {
  const durationMin = paperMinuteSplit(minutes).duration;
  const uniqueIds = [...new Set(versionIds.map((id) => id.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new Error("Choose at least one assessment for this role.");
  }
  const versions = await prisma.assessmentVersion.findMany({
    where: { id: { in: uniqueIds }, status: "PUBLISHED" },
    include: {
      tasks: { include: { key: true }, orderBy: { sequence: "asc" } },
      assessment: true,
    },
  });
  const ordered = uniqueIds
    .map((id) => versions.find((row) => row.id === id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  if (ordered.length === 0) {
    throw new Error("Choose a published assessment.");
  }
  const empty = ordered.find((row) => row.tasks.length === 0);
  if (empty) {
    throw new Error("That assessment has no questions yet.");
  }

  const first = ordered[0];
  const allTasks = ordered.flatMap((row) =>
    row.tasks.map((task) => ({
      ...task,
      sourcePaper: task.sourcePaper.trim() || row.assessment.name,
      sourceBriefing: row.instructions,
    })),
  );
  const selectedTasks = fitAssessmentTasks(allTasks, durationMin);
  if (selectedTasks.length === 0) {
    throw new Error("That assessment has no questions that fit the time you entered.");
  }
  const name =
    ordered.length === 1
      ? first.assessment.name
      : ordered.map((row) => row.assessment.name).join(" + ");
  const openFiles = ordered.flatMap((row) =>
    row.assessment.hasFile ? parseBriefingFiles(row.assessment.briefingFile) : [],
  );
  const fileLinks = ordered.flatMap((row) => parseFileLinks(row.assessment.fileLink));
  const assessment = await prisma.assessment.create({
    data: {
      roleVersionId: first.assessment.roleVersionId,
      name,
      durationMin,
      briefingFile: serializeBriefingFiles(openFiles),
      hasFile: openFiles.length > 0,
      fileLink: serializeFileLinks(fileLinks),
      templateLink: [...new Set(ordered.map((row) => row.assessment.templateLink.trim()).filter(Boolean))].join("\n"),
      needsBlankSheet: ordered.some((row) => row.assessment.needsBlankSheet),
      needsBlankDoc: ordered.some((row) => row.assessment.needsBlankDoc),
      needsUpload: ordered.some((row) => row.assessment.needsUpload),
      status: "PUBLISHED",
    },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: 1,
      status: "PUBLISHED",
      publishedAt: new Date(),
      instructions:
        (ordered.length === 1
          ? first.instructions.trim()
          : ordered
              .map((row) => row.instructions.trim())
              .filter(Boolean)
              .join("\n\n")) || "Answer the assessment. Save as you go. Answer keys are not shown.",
      aiPolicy: first.aiPolicy,
      criticalGates: first.criticalGates,
    },
  });

  let sequence = 1;
  for (const task of selectedTasks) {
      const created = await prisma.task.create({
        data: {
          assessmentVersionId: version.id,
          sequence,
          family: task.family,
          title: task.title,
          instructions: task.instructions,
          referenceMaterial: taskOnlyMaterial(task.sourceBriefing, task.referenceMaterial),
          responseType: task.responseType,
          timeLimitMin: task.timeLimitMin,
          aiAllowed: task.aiAllowed,
          searchAllowed: task.searchAllowed,
          evidenceNotes: task.evidenceNotes,
          module: task.module,
          optionsJson: task.optionsJson,
          competencyName: task.competencyName,
          sourceId: task.sourceId,
          sourcePaper: task.sourcePaper,
          isGate: task.isGate,
          unlockAfterMin: task.unlockAfterMin,
          allowUpload: task.allowUpload,
        },
      });
      if (task.key) {
        await prisma.taskKey.create({
          data: {
            taskId: created.id,
            answerKey: task.key.answerKey,
            rubric: task.key.rubric,
            evidence: task.key.evidence,
          },
        });
      }
      sequence += 1;
  }

  return prisma.assessmentVersion.findUniqueOrThrow({
    where: { id: version.id },
    include: { tasks: { select: { sourceId: true } } },
  });
}
