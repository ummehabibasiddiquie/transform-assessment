import { prisma } from "@/lib/db";
import { COMPANY_NAME } from "@/lib/invite-email";
import { lockCandidateDriveFiles } from "@/lib/google-drive";

export default async function DonePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { candidate: true, attempts: true },
  });
  const attempt = invite?.attempts[0];
  if (attempt?.status === "SUBMITTED") {
    try {
      await lockCandidateDriveFiles(attempt.id);
    } catch (error) {
      console.error("Google Drive file could not be locked.", error);
    }
  }

  return (
    <main className="min-h-screen bg-paper text-ink">
      <div className="mx-auto max-w-xl px-5 py-20">
        <p className="text-xs tracking-wide text-ink-soft">{COMPANY_NAME}</p>
        <h1 className="mt-4 font-serif text-4xl">Thank you{invite ? `, ${invite.candidate.name}` : ""}.</h1>
        <p className="mt-6 text-base leading-7 text-ink-soft">
          Your work has been submitted. The hiring team will review the evidence
          and get back to you after the review. You will not see scores or a hiring
          recommendation here.
        </p>
      </div>
    </main>
  );
}
