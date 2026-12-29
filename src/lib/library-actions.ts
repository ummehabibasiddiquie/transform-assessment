"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { audit } from "@/lib/audit";
import { importContentLibrary } from "@/lib/library-import";
import { parseChoices } from "@/lib/question-shape";
import { assessmentNameTaken, findActiveRoleByNameLevel, parseTestMinutes, trackRoleLabel } from "@/lib/assemble";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import JSZip from "jszip";
import { extractDocxText } from "@/lib/docx-text";
import { serializeBriefingFiles } from "@/lib/briefing-files";
import {
  assessmentFileLink,
  assessmentHasFileFlag,
  importQuestionSheet,
  isQuestionWorkbook,
  optionsJsonFor,
  questionFileBlocker,
  workbookBriefingText,
} from "@/lib/question-sheet";
import { publishNamedAssessmentPaper } from "@/lib/assemble";
import { ensureDefaultRounds, ensureDefaultRoundsForTracks } from "@/lib/interview-setup";

const PACK_SKIP = /(^|\/)(__macosx|\.ds_store|thumbs\.db)(\/|$)/i;
const PACK_EXT = /\.(docx|doc|pdf|xlsx|xls|csv|pptx|ppt|txt|png|jpe?g)$/i;

async function applyAssessmentFileChoices(
  assessmentId: string,
  choices: { needsBlankSheet: boolean; needsBlankDoc: boolean; needsUpload: boolean },
  options?: { keepImportedUpload?: boolean },
) {
  const workInGivenFile = choices.needsBlankSheet || choices.needsBlankDoc;
  const versions = await prisma.assessmentVersion.findMany({
    where: { assessmentId },
    include: { tasks: { orderBy: { sequence: "asc" }, select: { id: true, allowUpload: true } } },
  });
  const importedUpload = versions.some((version) => version.tasks.some((task) => task.allowUpload));
  const needsUpload =
    !workInGivenFile && (choices.needsUpload || Boolean(options?.keepImportedUpload && importedUpload));

  await prisma.assessment.update({
    where: { id: assessmentId },
    data: {
      needsBlankSheet: choices.needsBlankSheet,
      needsBlankDoc: choices.needsBlankDoc,
      needsUpload,
    },
  });

  if (!needsUpload) {
    if (!options?.keepImportedUpload || workInGivenFile) {
      await prisma.task.updateMany({
        where: { assessmentVersion: { assessmentId } },
        data: { allowUpload: false },
      });
    }
    return;
  }

  for (const version of versions) {
    if (version.tasks.some((task) => task.allowUpload)) continue;
    const last = version.tasks[version.tasks.length - 1];
    if (!last) continue;
    await prisma.task.update({
      where: { id: last.id },
      data: { allowUpload: true },
    });
  }
}

type PackFile = { name: string; bytes: Buffer };

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

async function filesFromAssessmentZip(raw: Buffer): Promise<{ workbook: Buffer; pack: PackFile[] }> {
  const zip = await JSZip.loadAsync(raw);
  const xlsxEntries: PackFile[] = [];
  const pack: PackFile[] = [];
  for (const [entryName, entry] of Object.entries(zip.files)) {
    if (entry.dir || PACK_SKIP.test(entryName)) continue;
    const base = entryName.split(/[/\\]/).pop() ?? entryName;
    if (!base || base.startsWith(".")) continue;
    const bytes = Buffer.from(await entry.async("nodebuffer"));
    const lower = entryName.toLowerCase();
    if (lower.endsWith(".xlsx")) {
      xlsxEntries.push({ name: base, bytes });
      continue;
    }
    if (PACK_EXT.test(lower)) pack.push({ name: base, bytes });
  }
  const workbookEntry =
    xlsxEntries.find((item) => {
      try {
        return isQuestionWorkbook(item.bytes);
      } catch {
        return false;
      }
    }) ?? xlsxEntries[0];
  if (!workbookEntry) {
    redirect(
      "/console/library?error=" +
        encodeURIComponent(
          "That zip needs the assessment Excel (Roles + Briefing + Tasks). Other files in the zip are given to the candidate.",
        ),
    );
  }
  for (const extra of xlsxEntries) {
    if (extra === workbookEntry) continue;
    pack.push(extra);
  }
  return { workbook: Buffer.from(workbookEntry.bytes), pack };
}

export async function importLibraryFile(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    redirect("/console/library?error=" + encodeURIComponent("Choose the Excel library file."));
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    redirect("/console/library?error=" + encodeURIComponent("Upload the .xlsx content library."));
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const summary = await importContentLibrary(prisma, buffer, {
    fileName: file.name,
    importedById: staff.userId,
  });
  await audit({
    actorId: staff.userId,
    action: "IMPORT_LIBRARY",
    entity: "LibraryImport",
    entityId: summary.fileName,
    metadata: { counts: summary.counts, errors: summary.errors.length },
  });
  redirect("/console/library?imported=1");
}

export async function addTrack(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const roleName = String(formData.get("roleName") ?? "").trim();
  const level = String(formData.get("level") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!roleName || !code) {
    redirect("/console/library?error=" + encodeURIComponent("Role name and code are required."));
  }
  const existingCode = await prisma.assessmentTrack.findUnique({ where: { code } });
  const duplicate = await findActiveRoleByNameLevel(prisma, roleName, level, existingCode?.code ?? "");
  if (duplicate) {
    redirect(
      "/console/library?error=" +
        encodeURIComponent(
          `${trackRoleLabel({ roleName, level })} already exists. Add the assessment on that role.`,
        ),
    );
  }
  const track = await prisma.assessmentTrack.upsert({
    where: { code },
    update: { roleName, level, description, status: "ACTIVE" },
    create: { code, roleName, level, description, paperKind: "ASSESSMENT", status: "ACTIVE" },
  });
  await ensureDefaultRounds(prisma, track.id);
  await audit({
    actorId: staff.userId,
    action: "ADD_TRACK",
    entity: "AssessmentTrack",
    entityId: code,
    metadata: { roleName, level },
  });
  redirect(`/console/library/questions/role/${encodeURIComponent(track.code)}?saved=track`);
}

export async function saveTrackDetails(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const roleName = String(formData.get("roleName") ?? "").trim();
  const level = String(formData.get("level") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!roleName) {
    redirect("/console/library?error=" + encodeURIComponent("Role name is required."));
  }
  const track = await prisma.assessmentTrack.findUnique({ where: { code } });
  if (!track) {
    redirect("/console/library?error=" + encodeURIComponent("That role was not found."));
  }
  const duplicate = await findActiveRoleByNameLevel(prisma, roleName, level, code);
  if (duplicate) {
    redirect(
      "/console/library?error=" +
        encodeURIComponent(
          `${trackRoleLabel({ roleName, level })} already exists. Keep one role for that name and level.`,
        ),
    );
  }
  await prisma.assessmentTrack.update({
    where: { code },
    data: { roleName, level, description },
  });
  await audit({
    actorId: staff.userId,
    action: "EDIT_TRACK",
    entity: "AssessmentTrack",
    entityId: code,
    metadata: { roleName, level },
  });
  redirect("/console/library?saved=" + encodeURIComponent("Role details saved."));
}

export async function saveAssessmentTemplate(formData: FormData) {
  await requireStaff("editAssessment");
  const assessmentId = String(formData.get("assessmentId") ?? "").trim();
  const trackCode = String(formData.get("trackCode") ?? "").trim();
  const needsBlankSheet = String(formData.get("needsBlankSheet") ?? "") === "on";
  const needsBlankDoc = String(formData.get("needsBlankDoc") ?? "") === "on";
  const needsUpload = String(formData.get("needsUpload") ?? "") === "on";
  const back = `/console/library/questions/role/${encodeURIComponent(trackCode)}?assessment=${encodeURIComponent(assessmentId)}`;
  const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment) {
    redirect(back + "&error=" + encodeURIComponent("That assessment was not found."));
  }
  await applyAssessmentFileChoices(assessmentId, { needsBlankSheet, needsBlankDoc, needsUpload });
  redirect(back + "&saved=" + encodeURIComponent("File choice saved."));
}

export async function saveTrackDuration(formData: FormData) {
  await requireStaff("editAssessment");
  const code = String(formData.get("code") ?? "").trim();
  const durationMin = parseTestMinutes(String(formData.get("durationMin") ?? ""));
  const returnTo = String(formData.get("returnTo") ?? "").trim();
  const fallback = `/console/library/questions/role/${code}`;
  const back = returnTo.startsWith("/console/library") ? returnTo : fallback;
  if (!code || !durationMin) {
    const error = encodeURIComponent("Enter a paper length between 15 and 120 minutes for this role.");
    redirect(back.includes("?") ? `${back}&error=${error}` : `${back}?error=${error}`);
  }
  const track = await prisma.assessmentTrack.findUnique({ where: { code } });
  if (!track) {
    redirect("/console/library?error=" + encodeURIComponent("That role was not found."));
  }
  await prisma.assessmentTrack.update({
    where: { code },
    data: { durationMin },
  });
  redirect(back.includes("?") ? `${back}&saved=time` : `${back}?saved=time`);
}

export async function importRoleQuestions(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const file = formData.get("file");
  const needsBlankSheet = String(formData.get("needsBlankSheet") ?? "") === "on";
  const needsBlankDoc = String(formData.get("needsBlankDoc") ?? "") === "on";
  const needsUpload = String(formData.get("needsUpload") ?? "") === "on";
  if (!(file instanceof File) || file.size === 0) {
    redirect("/console/library?error=" + encodeURIComponent("Choose the Excel question file."));
  }
  const lower = file.name.toLowerCase();
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".zip")) {
    redirect(
      "/console/library?error=" +
        encodeURIComponent(
          "Upload the assessment Excel, or a zip with that Excel plus every file the candidate should receive.",
        ),
    );
  }
  const trackCode = String(formData.get("trackCode") ?? "").trim();
  const paperTitle = String(formData.get("paperTitle") ?? "").trim();
  const mode = formData.get("mode") === "replace" ? "replace" : "add";
  const raw = Buffer.from(await file.arrayBuffer());
  let buffer = raw;
  let pack: PackFile[] = [];
  if (lower.endsWith(".zip")) {
    const extracted = await filesFromAssessmentZip(raw);
    buffer = Buffer.from(extracted.workbook);
    pack = extracted.pack;
  }
  if (trackCode) {
    const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
    if (!track || track.status !== "ACTIVE") {
      redirect("/console/library?error=" + encodeURIComponent("Choose an existing role for this paper."));
    }
    if (!paperTitle) {
      redirect(
        `/console/library/questions/role/${encodeURIComponent(trackCode)}?error=` +
          encodeURIComponent("Give this assessment a name."),
      );
    }
    if (await assessmentNameTaken(prisma, track, paperTitle)) {
      redirect(
        `/console/library/questions/role/${encodeURIComponent(trackCode)}?error=` +
          encodeURIComponent(
            `This role already has an assessment named ${paperTitle}. Use a different name.`,
          ),
      );
    }
  }
  const blocked = questionFileBlocker(buffer, pack.length, trackCode);
  const roleBack = trackCode
    ? `/console/library/questions/role/${encodeURIComponent(trackCode)}`
    : "/console/library";
  if (blocked) {
    redirect(roleBack + "?error=" + encodeURIComponent(blocked));
  }
  const summary = await importQuestionSheet(prisma, buffer, mode, trackCode, !paperTitle);
  if (summary.roleCodes.length > 0) {
    const importedTracks = await prisma.assessmentTrack.findMany({
      where: { code: { in: summary.roleCodes } },
      select: { id: true },
    });
    await ensureDefaultRoundsForTracks(
      prisma,
      importedTracks.map((track) => track.id),
    );
  }
  const fileFlag = assessmentHasFileFlag(buffer, pack.length);
  const fileLink = assessmentFileLink(buffer) ?? "";
  if (fileFlag.hasFile && pack.length > 0 && trackCode) {
    const track = await prisma.assessmentTrack.findUnique({
      where: { code: trackCode },
      select: { parentProfile: true },
    });
    const docx = pack.find((item) => item.name.toLowerCase().endsWith(".docx"));
    if (track && !track.parentProfile.trim() && docx) {
      const extractedText = await extractDocxText(docx.bytes);
      if (extractedText.trim()) {
        await prisma.assessmentTrack.update({
          where: { code: trackCode },
          data: { parentProfile: extractedText },
        });
      }
    }
  }
  if (trackCode && paperTitle && summary.created + summary.updated > 0) {
    try {
      const published = await publishNamedAssessmentPaper(
        prisma,
        trackCode,
        paperTitle,
        summary.importedSourceIds,
        { hasFile: fileFlag.hasFile, briefingFile: "", fileLink },
      );
      await applyAssessmentFileChoices(
        published.assessment.id,
        { needsBlankSheet, needsBlankDoc, needsUpload },
        { keepImportedUpload: true },
      );
      const briefing = workbookBriefingText(buffer, trackCode);
      if (briefing) {
        await prisma.assessmentVersion.update({
          where: { id: published.version.id },
          data: { instructions: briefing },
        });
      }
      const publishedTrack = await prisma.assessmentTrack.findUnique({
        where: { code: trackCode },
        select: { id: true },
      });
      if (publishedTrack) await ensureDefaultRounds(prisma, publishedTrack.id);
      if (fileFlag.hasFile && pack.length > 0) {
        const folder = path.join(
          process.cwd(),
          "uploads",
          "briefings",
          trackCode,
          published.assessment.id,
        );
        await mkdir(folder, { recursive: true });
        const storedPaths: string[] = [];
        for (const item of pack) {
          const stored = safeFileName(item.name);
          await writeFile(path.join(folder, stored), item.bytes);
          storedPaths.push(path.posix.join(trackCode, published.assessment.id, stored));
        }
        await prisma.assessment.update({
          where: { id: published.assessment.id },
          data: { briefingFile: serializeBriefingFiles(storedPaths), hasFile: true },
        });
      }
    } catch (error) {
      redirect(
        roleBack +
          "?error=" +
          encodeURIComponent(error instanceof Error ? error.message : "Could not save this assessment."),
      );
    }
  } else if (pack.length > 0 && summary.roleCodes.length > 0) {
    const assessmentCodes = await prisma.assessmentTrack.findMany({
      where: { code: { in: summary.roleCodes } },
      select: { code: true, parentProfile: true },
    });
    for (const track of assessmentCodes) {
      const folder = path.join(process.cwd(), "uploads", "briefings", track.code);
      await mkdir(folder, { recursive: true });
      const storedPaths: string[] = [];
      let extractedText = "";
      for (const item of pack) {
        const stored = safeFileName(item.name);
        await writeFile(path.join(folder, stored), item.bytes);
        storedPaths.push(path.posix.join(track.code, stored));
        if (!extractedText && stored.toLowerCase().endsWith(".docx")) {
          extractedText = await extractDocxText(Buffer.from(item.bytes));
        }
      }
      await prisma.assessmentTrack.update({
        where: { code: track.code },
        data: {
          briefingFile: serializeBriefingFiles(storedPaths),
          ...(extractedText && !track.parentProfile.trim()
            ? { parentProfile: extractedText }
            : {}),
        },
      });
    }
  }
  await audit({
    actorId: staff.userId,
    action: "IMPORT_ROLE_QUESTIONS",
    entity: "BankItem",
    entityId: file.name,
    metadata: {
      mode,
      created: summary.created,
      updated: summary.updated,
      retired: summary.retired,
      sections: summary.sections,
      roles: summary.roles,
      errors: summary.errors.length,
    },
  });
  if (summary.created + summary.updated === 0) {
    redirect(
      roleBack +
        "?error=" +
        encodeURIComponent(summary.errors[0] ?? "No tasks were imported."),
    );
  }
  const parts = [
    `${summary.created} added, ${summary.updated} updated`,
    mode === "replace" && !summary.replaceSkipped
      ? `${summary.retired} previous questions/roles removed`
      : "",
  ].filter(Boolean);
  const changed = summary.sections.length ? ` Changed: ${summary.sections.join(", ")}.` : "";
  const note = summary.replaceSkipped
    ? ` No valid questions were found, so the previous library was left unchanged. First problem: ${summary.errors[0] ?? "empty file"}`
    : summary.errors.length
      ? ` ${summary.errors.length} row(s) skipped. First problem: ${summary.errors[0]}`
      : "";
  redirect(
    roleBack +
      "?saved=" +
      encodeURIComponent(`${parts.join(", ")}.${changed}${note}`),
  );
}

function consoleReturn(formData: FormData, fallback: string) {
  const raw = String(formData.get("returnTo") ?? "");
  if (raw.startsWith("/console/")) return raw;
  return fallback;
}

export async function addBankQuestion(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const trackCode = String(formData.get("trackCode") ?? "").trim();
  const moduleName = String(formData.get("module") ?? "ROLE");
  const title = String(formData.get("title") ?? "").trim();
  const prompt = String(formData.get("prompt") ?? "").trim();
  const responseType = String(formData.get("responseType") ?? "MCQ");
  const answerKey = String(formData.get("answerKey") ?? "").trim();
  const choices = parseChoices(String(formData.get("options") ?? ""));
  const back = consoleReturn(formData, "/console/library");
  if (!title || !prompt) {
    redirect(`${back}${back.includes("?") ? "&" : "?"}error=` + encodeURIComponent("Title and question text are required."));
  }
  const track = trackCode
    ? await prisma.assessmentTrack.findUnique({ where: { code: trackCode } })
    : null;
  if (moduleName === "ROLE" && !track) {
    redirect(`${back}${back.includes("?") ? "&" : "?"}error=` + encodeURIComponent("Choose a role for a role question."));
  }
  const sourceId = `MANUAL-${Date.now()}`;
  await prisma.bankItem.create({
    data: {
      sourceId,
      module: moduleName,
      ...(moduleName === "ROLE" && track?.id ? { track: { connect: { id: track.id } } } : {}),
      responseType: choices.length >= 2 && responseType === "SHORT" ? "MCQ" : responseType,
      title,
      prompt,
      optionsJson: JSON.stringify(choices),
      answerKey,
      aiAllowed: formData.get("aiAllowed") === "on",
      searchAllowed: formData.get("searchAllowed") === "on",
      status: "APPROVED",
      bank: "MANUAL",
      timeLimitMin: Number(formData.get("timeLimitMin") || 2),
    },
  });
  await audit({
    actorId: staff.userId,
    action: "ADD_QUESTION",
    entity: "BankItem",
    entityId: sourceId,
    metadata: { module: moduleName, trackCode },
  });
  redirect(back.includes("?") ? `${back}&saved=1` : `${back}?saved=1`);
}

export async function retireBankQuestion(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const id = String(formData.get("id") ?? "");
  const back = consoleReturn(formData, "/console/assessment");
  const item = await prisma.bankItem.findUnique({ where: { id } });
  if (!item) {
    redirect(`${back}${back.includes("?") ? "&" : "?"}error=` + encodeURIComponent("That question was not found."));
  }
  await prisma.bankItem.update({
    where: { id },
    data: { status: "RETIRED" },
  });
  await audit({
    actorId: staff.userId,
    action: "RETIRE_QUESTION",
    entity: "BankItem",
    entityId: item.sourceId,
  });
  redirect(back);
}

export async function saveBankQuestion(formData: FormData) {
  const staff = await requireStaff("editAssessment");
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const prompt = String(formData.get("prompt") ?? "").trim();
  const responseType = String(formData.get("responseType") ?? "MCQ");
  const options = String(formData.get("options") ?? "");
  const answerKey = String(formData.get("answerKey") ?? "").trim();
  if (!id || !title || !prompt) {
    redirect("/console/library/questions?error=" + encodeURIComponent("Title and question text are required."));
  }
  const item = await prisma.bankItem.findUnique({ where: { id } });
  if (!item) {
    redirect("/console/library/questions?error=" + encodeURIComponent("That question was not found."));
  }
  const choices = parseChoices(options);
  await prisma.bankItem.update({
    where: { id },
    data: {
      title,
      prompt,
      responseType,
      optionsJson: optionsJsonFor(responseType, options, choices),
      answerKey,
      competency: String(formData.get("competency") ?? "").trim(),
      difficulty: String(formData.get("difficulty") ?? "").trim(),
      timeLimitMin: Number(formData.get("timeLimitMin") || item.timeLimitMin || 2),
      aiAllowed: formData.get("aiAllowed") === "on",
      searchAllowed: formData.get("searchAllowed") === "on",
      status: String(formData.get("status") ?? "APPROVED") === "RETIRED" ? "RETIRED" : "APPROVED",
    },
  });
  await audit({
    actorId: staff.userId,
    action: "UPDATE_QUESTION",
    entity: "BankItem",
    entityId: item.sourceId,
  });
  const back = consoleReturn(formData, "");
  if (back) {
    redirect(back.includes("?") ? `${back}&saved=1` : `${back}?saved=1`);
  }
  const role = item.trackId
    ? (await prisma.assessmentTrack.findUnique({ where: { id: item.trackId } }))?.code
    : null;
  redirect(role ? `/console/library/questions/role/${role}?saved=1` : "/console/library?saved=1");
}
