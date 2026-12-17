import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCandidateSession } from "@/lib/auth";
import { COMPANY_NAME } from "@/lib/invite-email";
import { parsePracticalPrompt } from "@/lib/practical-task";
import { isTaskLocked, remainingUnlockMs } from "@/lib/task-unlock";
import {
  briefingDisplayName,
  candidateOpenFiles,
  fileLinkLabel,
  parseFileLinks,
} from "@/lib/briefing-files";
import { AssessmentPaper } from "@/components/AssessmentPaper";

export default async function CandidatePaperPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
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
          assessment: true,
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

  const assessment = attempt.assessmentVersion.assessment;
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
        paperName={attempt.assessmentVersion.assessment.name}
        briefing={attempt.assessmentVersion.instructions}
        files={files}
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
            practical:
              task.responseType === "PRACTICAL" ? parsePracticalPrompt(task.instructions) : null,
          };
        })}
      />
    </main>
  );
}
