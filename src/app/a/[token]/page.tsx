import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { startAttempt } from "@/lib/actions";
import {
  COMPANY_NAME,
  formatDuration,
  HR_CONTACT_EMAIL,
  HR_CONTACT_PHONE,
  TEST_DURATION_MIN,
} from "@/lib/invite-email";

export default async function CandidateIntroPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: {
      candidate: true,
      assessmentVersion: {
        include: {
          assessment: {
            include: { roleVersion: { include: { role: true } } },
          },
        },
      },
      attempts: true,
    },
  });
  if (!invite) notFound();

  const submitted = invite.attempts.some((item) => item.status === "SUBMITTED");
  const started = invite.attempts.some((item) => item.status === "IN_PROGRESS");
  const version = invite.assessmentVersion;
  const role = version.assessment.roleVersion.role;
  const duration = formatDuration(version.assessment.durationMin || TEST_DURATION_MIN);

  return (
    <main className="min-h-screen bg-paper text-ink">
      <div className="mx-auto max-w-2xl px-5 py-12 lg:py-20">
        <p className="text-xs tracking-wide text-ink-soft">{COMPANY_NAME}</p>
        <h1 className="mt-4 font-serif text-4xl tracking-tight">{role.name}</h1>
        <p className="mt-2 text-lg text-ink-soft">{version.assessment.name}</p>
        <p className="mt-6 text-sm text-ink-soft">Hello {invite.candidate.name}.</p>
        <div className="mt-8 space-y-4 rounded-lg border border-line bg-paper-2 p-5 text-base leading-7">
          <p className="text-sm font-medium">Before you start</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>Sit in a quiet place where you will not be interrupted.</li>
            <li>This test will take {duration}. Set aside that full time before you start.</li>
            <li>Use a stable internet connection. Keep this page open until you submit.</li>
            <li>Use a laptop or desktop if you can. A phone screen is harder for this test.</li>
            <li>Read each task carefully. Answers save as you type.</li>
            <li>Do not use another person, notes, or tools unless a task says you may.</li>
            <li>The questions open only after you start. You cannot change answers after you submit.</li>
          </ul>
          <p className="text-sm text-ink-soft">
            If the page does not load, contact HR at {HR_CONTACT_EMAIL} or {HR_CONTACT_PHONE}.
          </p>
        </div>
        {submitted ? (
          <p className="mt-8 text-sm">This assessment has already been submitted. Thank you.</p>
        ) : (
          <form action={startAttempt.bind(null, token)} className="mt-8">
            <button className="btn-primary rounded-md px-5 py-2.5 text-sm font-medium">
              {started ? "Continue assessment" : "Start assessment"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
