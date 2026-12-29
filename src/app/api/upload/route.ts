import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCandidateSession } from "@/lib/auth";
import { isTaskLocked } from "@/lib/task-unlock";
import { inviteExpiredForAttempt } from "@/lib/invite-expiry";
import { candidateUploadFileName } from "@/lib/candidate-file-name";
import { storeCandidateUpload } from "@/lib/onedrive";
import { parseJson } from "@/lib/json";

type StoredFile = { name: string; size: number; stored: string };

async function writeTaskFiles(attemptId: string, taskId: string, files: StoredFile[]) {
  const existing = await prisma.response.findUnique({
    where: { attemptId_taskId: { attemptId, taskId } },
    select: { contentJson: true, resourceLogJson: true },
  });
  const content = parseJson<Record<string, unknown>>(existing?.contentJson ?? "{}", {});
  content.files = files;
  await prisma.response.upsert({
    where: { attemptId_taskId: { attemptId, taskId } },
    create: {
      attemptId,
      taskId,
      contentJson: JSON.stringify(content),
      resourceLogJson: existing?.resourceLogJson ?? "{}",
    },
    update: {
      contentJson: JSON.stringify(content),
      savedAt: new Date(),
    },
  });
}

function savedFiles(contentJson: string | undefined) {
  const content = parseJson<Record<string, unknown>>(contentJson ?? "{}", {});
  if (!Array.isArray(content.files)) return [];
  return content.files.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const file = item as { name?: unknown; size?: unknown; stored?: unknown };
    if (typeof file.stored !== "string" || !file.stored) return [];
    return [
      {
        name: typeof file.name === "string" ? file.name : "Uploaded file",
        size: typeof file.size === "number" ? file.size : 0,
        stored: file.stored,
      },
    ];
  });
}

const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED = new Set(["zip", "xlsx", "xls", "docx", "doc", "pdf", "csv"]);

export async function POST(request: Request) {
  const session = await getCandidateSession();
  if (!session?.attemptId) {
    return NextResponse.json({ error: "Not signed in as a candidate." }, { status: 401 });
  }

  const form = await request.formData();
  const taskId = String(form.get("taskId") ?? "");
  const action = String(form.get("action") ?? "upload");
  const file = form.get("file");
  if (!taskId) {
    return NextResponse.json({ error: "Missing task." }, { status: 400 });
  }
  if (action !== "remove" && (!(file instanceof File) || file.size === 0)) {
    return NextResponse.json({ error: "Choose a file to attach." }, { status: 400 });
  }
  if (file instanceof File && file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is larger than 15 MB." }, { status: 400 });
  }
  if (file instanceof File) {
    const ext = path.extname(file.name).replace(".", "").toLowerCase();
    if (!ALLOWED.has(ext)) {
      return NextResponse.json({ error: "Attach a zip, Excel, Word, PDF, or CSV file." }, { status: 400 });
    }
  }

  const attempt = await prisma.attempt.findUnique({
    where: { id: session.attemptId },
    include: {
      candidate: { select: { name: true } },
      assessmentVersion: {
        include: { assessment: { include: { roleVersion: { include: { role: { select: { name: true } } } } } } },
      },
    },
  });
  if (!attempt || attempt.status === "SUBMITTED") {
    return NextResponse.json({ error: "This attempt can no longer be edited." }, { status: 403 });
  }
  if (await inviteExpiredForAttempt(attempt.id)) {
    return NextResponse.json(
      { error: "This assessment link has expired. The last date and time to complete it has passed." },
      { status: 403 },
    );
  }
  const assessment = attempt.assessmentVersion.assessment;
  if (assessment.needsBlankSheet || assessment.needsBlankDoc) {
    const givenFile =
      assessment.needsBlankSheet && assessment.needsBlankDoc
        ? "Excel file and Word file"
        : assessment.needsBlankDoc
          ? "Word file"
          : "Excel file";
    return NextResponse.json(
      { error: `Do it in the given ${givenFile}. File upload is not used for this assessment.` },
      { status: 403 },
    );
  }
  const task = await prisma.task.findFirst({
    where: { id: taskId, assessmentVersionId: attempt.assessmentVersionId },
    select: { id: true, allowUpload: true, unlockAfterMin: true },
  });
  if (!task?.allowUpload) {
    return NextResponse.json({ error: "This task does not accept a file." }, { status: 403 });
  }
  if (isTaskLocked(attempt.startedAt, task.unlockAfterMin)) {
    return NextResponse.json({ error: "This part is not open yet." }, { status: 403 });
  }

  const existing = await prisma.response.findUnique({
    where: { attemptId_taskId: { attemptId: attempt.id, taskId: task.id } },
    select: { contentJson: true },
  });
  const currentFiles = savedFiles(existing?.contentJson);

  if (action === "remove") {
    const stored = String(form.get("stored") ?? "");
    if (!stored.startsWith(`${attempt.id}/${task.id}/`)) {
      return NextResponse.json({ error: "That file is not on this task." }, { status: 400 });
    }
    const nextFiles = currentFiles.filter((item) => item.stored !== stored);
    await writeTaskFiles(attempt.id, task.id, nextFiles);
    return NextResponse.json({ files: nextFiles });
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a file to attach." }, { status: 400 });
  }

  const displayName = candidateUploadFileName({
    candidateName: attempt.candidate.name,
    roleName: attempt.assessmentVersion.assessment.roleVersion.role.name,
    originalName: file.name,
  });
  const bytes = Buffer.from(await file.arrayBuffer());
  const safeName = `${Date.now()}-${displayName}`;
  const relative = path.posix.join(attempt.id, task.id, safeName);
  const folder = path.join(process.cwd(), "uploads", "candidate", attempt.id, task.id);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, safeName), bytes);
  try {
    await storeCandidateUpload(displayName, bytes);
  } catch (error) {
    console.error("OneDrive could not store the candidate upload.", error);
  }

  const saved = { name: displayName, size: file.size, stored: relative };
  const nextFiles = [...currentFiles.filter((item) => item.stored !== relative), saved];
  await writeTaskFiles(attempt.id, task.id, nextFiles);

  return NextResponse.json({
    file: saved,
    files: nextFiles,
  });
}
