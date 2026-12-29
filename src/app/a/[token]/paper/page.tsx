import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCandidateSession } from "@/lib/auth";
import { COMPANY_NAME, roleNameForMail } from "@/lib/invite-email";
import { parsePracticalPrompt } from "@/lib/practical-task";
import { isTaskLocked, remainingUnlockMs } from "@/lib/task-unlock";
import {
  briefingDisplayName,
  candidateOpenFiles,
  fileLinkLabel,
  parseFileLinks,
} from "@/lib/briefing-files";
import { AssessmentPaper } from "@/components/AssessmentPaper";
import { copyCandidateDriveFiles, lockExpiredCandidateFiles } from "@/lib/onedrive";
import { ExpiredInvite } from "@/components/ExpiredInvite";
import { inviteExpiredForToken } from "@/lib/invite-expiry";

export default async function CandidatePaperPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ task?: string }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const session = await getCandidateSession();
  if (!session?.attemptId || session.inviteToken !== token) {
    redirect(`/a/${token}`);
  }

  const attempt = await prisma.attempt.findUnique({
    where: { id: session.attemptId },
    include: {
      responses: true,
      assessmentVersion: {
        include: {
          assessment: { include: { roleVersion: { include: { role: true } } } },
          tasks: {
            orderBy: { sequence: "asc" },
            select: {
              id: true,
              sequence: true,
              family: true,
              title: true,
              instructions: true,
              referenceMaterial: true,
              timeLimitMin: true,
              aiAllowed: true,
              searchAllowed: true,
              responseType: true,
              optionsJson: true,
              module: true,
              unlockAfterMin: true,
              allowUpload: true,
              sourcePaper: true,
            },
          },
        },
      },
    },
  });
  if (!attempt) redirect(`/a/${token}`);
  if (attempt.status === "SUBMITTED") redirect(`/a/${token}/done`);
  if (await inviteExpiredForToken(token)) return <ExpiredInvite />;

  const assessment = attempt.assessmentVersion.assessment;
  try {
    await copyCandidateDriveFiles(attempt.id);
    await lockExpiredCandidateFiles(attempt.id);
  } catch (error) {
    console.error("OneDrive file could not be prepared.", error);
  }
  const driveFiles = await prisma.candidateFile.findMany({
    where: { candidateId: attempt.candidateId, fileUrl: { not: "" } },
    orderBy: { createdAt: "asc" },
  });
  const files = [
    ...candidateOpenFiles(assessment).map((file) => ({
      href: `/api/briefing?token=${token}&file=${encodeURIComponent(file)}`,
      label: briefingDisplayName(file),
    })),
    ...parseFileLinks(assessment.fileLink).map((link) => ({
      href: link,
      label: fileLinkLabel(link),
      external: true,
    })),
  ];
  const workFiles = driveFiles.map((file) => ({
    href: file.fileUrl,
    label: file.fileName || (file.templateUrl === "blank-doc" ? "Word file" : "Excel file"),
    kind: file.templateUrl === "blank-doc" ? ("doc" as const) : ("sheet" as const),
    viewOnly: file.access === "VIEW",
  }));
  const workFileMissing =
    Boolean(assessment.needsBlankSheet || assessment.needsBlankDoc) && workFiles.length === 0;
  const workFileLabel =
    assessment.needsBlankSheet && assessment.needsBlankDoc
      ? "Excel file and Word file"
      : assessment.needsBlankDoc
        ? "Word file"
        : "Excel file";
  const workInGivenFile = Boolean(assessment.needsBlankSheet || assessment.needsBlankDoc);

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line px-5 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <p className="text-xs tracking-wide text-ink-soft">{COMPANY_NAME}</p>
          <p className="text-xs text-ink-soft">
            {attempt.assessmentVersion.assessment.durationMin} minutes
          </p>
        </div>
      </header>
      <AssessmentPaper
        token={token}
        paperName={roleNameForMail(attempt.assessmentVersion.assessment.roleVersion.role.name)}
        briefing={attempt.assessmentVersion.instructions}
        files={files}
        workFiles={workFiles}
        workFileMissing={workFileMissing}
        workFileLabel={workFileLabel}
        initialSequence={
          Number(query.task) > 0 ? Number(query.task) : attempt.currentTaskSequence || 1
        }
        tasks={attempt.assessmentVersion.tasks.map((task) => {
          const response = attempt.responses.find((item) => item.taskId === task.id);
          const locked = isTaskLocked(attempt.startedAt, task.unlockAfterMin);
          return {
            ...task,
            instructions: task.responseType === "PRACTICAL" ? "" : task.instructions,
            locked,
            remainingMs: remainingUnlockMs(attempt.startedAt, task.unlockAfterMin),
            initialContent: response?.contentJson ?? "{}",
            initialLog: response?.resourceLogJson ?? "{}",
            allowUpload: workInGivenFile ? false : task.allowUpload,
            fileTaskNote:
              workInGivenFile && task.allowUpload
                ? `Do it in the given ${workFileLabel}. This task is scored from that file.`
                : "",
            practical:
              task.responseType === "PRACTICAL" ? parsePracticalPrompt(task.instructions) : null,
          };
        })}
      />
    </main>
  );
}
