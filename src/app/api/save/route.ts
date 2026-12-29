import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCandidateSession } from "@/lib/auth";
import { isTaskLocked } from "@/lib/task-unlock";
import { inviteExpiredForAttempt } from "@/lib/invite-expiry";
import { parseJson } from "@/lib/json";

export async function POST(request: Request) {
  const session = await getCandidateSession();
  if (!session?.attemptId) {
    return NextResponse.json({ error: "Not signed in as a candidate." }, { status: 401 });
  }

  const body = (await request.json()) as {
    taskId?: string;
    content?: unknown;
    resourceLog?: unknown;
    sequence?: number;
  };
  if (!body.taskId) {
    return NextResponse.json({ error: "Missing task." }, { status: 400 });
  }

  const attempt = await prisma.attempt.findUnique({
    where: { id: session.attemptId },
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

  const task = await prisma.task.findFirst({
    where: {
      id: body.taskId,
      assessmentVersionId: attempt.assessmentVersionId,
    },
    select: { id: true, unlockAfterMin: true },
  });
  if (!task) {
    return NextResponse.json({ error: "That task is not on this paper." }, { status: 403 });
  }
  if (isTaskLocked(attempt.startedAt, task.unlockAfterMin)) {
    return NextResponse.json({ error: "This part is not open yet." }, { status: 403 });
  }

  const existing = await prisma.response.findUnique({
    where: {
      attemptId_taskId: {
        attemptId: attempt.id,
        taskId: task.id,
      },
    },
    select: { contentJson: true },
  });
  const incoming =
    body.content && typeof body.content === "object" && !Array.isArray(body.content)
      ? { ...(body.content as Record<string, unknown>) }
      : {};
  if (!Array.isArray(incoming.files) && existing) {
    const previous = parseJson<Record<string, unknown>>(existing.contentJson, {});
    if (Array.isArray(previous.files)) incoming.files = previous.files;
  }

  await prisma.response.upsert({
    where: {
      attemptId_taskId: {
        attemptId: attempt.id,
        taskId: task.id,
      },
    },
    create: {
      attemptId: attempt.id,
      taskId: task.id,
      contentJson: JSON.stringify(incoming),
      resourceLogJson: JSON.stringify(body.resourceLog ?? {}),
    },
    update: {
      contentJson: JSON.stringify(incoming),
      resourceLogJson: JSON.stringify(body.resourceLog ?? {}),
      savedAt: new Date(),
    },
  });

  if (typeof body.sequence === "number") {
    await prisma.attempt.update({
      where: { id: attempt.id },
      data: { currentTaskSequence: body.sequence },
    });
  }

  return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
}
