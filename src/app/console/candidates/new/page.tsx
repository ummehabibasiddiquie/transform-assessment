import { inviteCandidate } from "@/lib/actions";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { InviteFields } from "@/components/InviteFields";
import { SubmitButton } from "@/components/SubmitButton";
import { defaultCompleteByInput, HR_CONTACT_EMAIL } from "@/lib/invite-email";
import { mailConfigured } from "@/lib/mail";
import {
  ensureAssessmentInvitePapers,
  inviteRolesFromLibrary,
  publishedPapersForInvite,
} from "@/lib/papers";
import { ensureHrExecutiveTracks } from "@/lib/hr-rounds";
import { ensureHiringProcesses, ensureSysAdminTracks } from "@/lib/hiring-process";

export const maxDuration = 60;

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireStaff("invite");
  const { error = "" } = await searchParams;
  await ensureHrExecutiveTracks(prisma);
  await ensureSysAdminTracks(prisma);
  await ensureHiringProcesses(prisma);
  await ensureAssessmentInvitePapers(prisma);
  const [tracks, papers] = await Promise.all([
    prisma.assessmentTrack.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ roleName: "asc" }, { level: "asc" }],
    }),
    publishedPapersForInvite(prisma),
  ]);

  return (
    <div className="max-w-3xl">
      <p className="text-xs uppercase tracking-[0.2em] text-staff-muted">
        Candidate access
      </p>
      <h1 className="mt-2 font-serif text-4xl text-staff-strong">Invite a candidate</h1>
      <p className="mt-4 text-sm leading-6 text-staff-body">
        Choose any role. Send an online assessment, or add the person for interview rounds only.
        The same role can do either. Add the assessment or the rounds on that role first.
      </p>
      {mailConfigured() ? (
        <p className="mt-3 text-sm text-staff-muted">
          Candidates are asked to contact {HR_CONTACT_EMAIL} if they have questions.
        </p>
      ) : (
        <p className="mt-3 text-sm text-staff-accent">
          SMTP is not set, so the invite will still be created but the email
          will not send. Add SMTP_HOST, SMTP_USER, and SMTP_PASS, then use Send
          invitation email on the candidate record.
        </p>
      )}
      {error ? <p className="mt-4 text-sm text-staff-accent">{error}</p> : null}
      <form action={inviteCandidate} className="mt-8 space-y-5">
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Full name
          </span>
          <input
            name="name"
            required
            className="w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong outline-none focus:border-staff-accent"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Email
          </span>
          <input
            name="email"
            type="email"
            required
            className="w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong outline-none focus:border-staff-accent"
          />
        </label>
        <InviteFields
          roles={inviteRolesFromLibrary(tracks, papers)}
          completeByDefault={defaultCompleteByInput()}
        />
        <SubmitButton
          pendingText="Inviting candidate…"
          className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg"
        >
          Invite candidate
        </SubmitButton>
        {tracks.length === 0 ? (
          <p className="text-sm text-staff-accent">
            Import the content library before inviting.
          </p>
        ) : null}
      </form>
    </div>
  );
}
