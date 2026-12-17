import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCandidateSession } from "@/lib/auth";
import { isTaskLocked } from "@/lib/task-unlock";

const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED = new Set(["zip", "xlsx", "xls", "docx", "doc", "pdf", "csv"]);

export async function POST(request: Request) {
  const session = await getCandidateSession();
  if (!session?.attemptId) {
    return NextResponse.json({ error: "Not signed in as a candidate." }, { status: 401 });
  }

  const form = await request.formData();
  const taskId = String(form.get("taskId") ?? "");
  const file = form.get("file");
  if (!taskId || !(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose a file to attach." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is larger than 15 MB." }, { status: 400 });
  }
  const ext = path.extname(file.name).replace(".", "").toLowerCase();
  if (!ALLOWED.has(ext)) {
    return NextResponse.json({ error: "Attach a zip, Excel, Word, PDF, or CSV file." }, { status: 400 });
  }

  const attempt = await prisma.attempt.findUnique({ where: { id: session.attemptId } });
  if (!attempt || attempt.status === "SUBMITTED") {
    return NextResponse.json({ error: "This attempt can no longer be edited." }, { status: 403 });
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

  const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80)}`;
  const relative = path.posix.join(attempt.id, task.id, safeName);
  const folder = path.join(process.cwd(), "uploads", "candidate", attempt.id, task.id);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, safeName), Buffer.from(await file.arrayBuffer()));

  return NextResponse.json({
    file: { name: file.name, size: file.size, stored: relative },
  });
}
