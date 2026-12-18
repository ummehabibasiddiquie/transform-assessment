import Link from "next/link";
import { requireStaff } from "@/lib/access";
import { prisma } from "@/lib/db";
import { CandidateTable } from "@/components/CandidateTable";

export default async function ConsoleHome() {
  await requireStaff("viewDashboard");
  const [roles, publishedVersions, candidates] = await Promise.all([
    prisma.role.count({ where: { status: "ACTIVE" } }),
    prisma.assessmentVersion.count({ where: { status: "PUBLISHED" } }),
    prisma.candidate.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        attempts: { orderBy: { startedAt: "desc" }, take: 1 },
        decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        invites: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            createdAt: true,
            emailSentAt: true,
            assessmentVersion: { select: { assessment: { select: { name: true } } } },
          },
        },
      },
    }),
  ]);

  const invited = candidates.filter((c) => c.status === "INVITED").length;
  const inProgress = candidates.filter((c) => c.status === "IN_PROGRESS").length;
  const awaiting = candidates.filter((c) => c.status === "COMPLETED");
  const decided = candidates.filter((c) => c.status === "DECIDED").length;
  const scored = candidates
    .map((c) => c.attempts[0]?.testScore)
    .filter((score): score is number => typeof score === "number");
  const average =
    scored.length > 0
      ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10
      : null;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-staff-muted">
            All roles
          </p>
          <h1 className="mt-2 font-serif text-4xl text-staff-strong">Dashboard</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-staff-body">
            Snapshot of hiring work. Open Candidates for the full list, or
            Assessments to see the papers already uploaded.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/console/candidates"
            className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
          >
            All candidates
          </Link>
          <Link
            href="/console/candidates/new"
            className="rounded-md bg-staff-accent px-4 py-2 text-sm font-medium text-staff-bg"
          >
            Invite candidate
          </Link>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Invited" value={String(invited)} />
        <Stat label="In progress" value={String(inProgress)} />
        <Stat label="Awaiting review" value={String(awaiting.length)} />
        <Stat label="Decided" value={String(decided)} />
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Active roles" value={String(roles)} />
        <Stat label="Published papers" value={String(publishedVersions)} />
        <Stat label="Average test score" value={average == null ? "—" : `${average}%`} />
      </section>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <h2 className="font-serif text-2xl text-staff-strong">Needs reviewer action</h2>
          <Link className="text-sm text-staff-accent" href="/console/candidates?status=COMPLETED">
            View all candidates
          </Link>
        </div>
        <CandidateTable candidates={awaiting} />
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-staff-line bg-staff-panel px-4 py-4">
      <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">{label}</p>
      <p className="mt-2 font-serif text-3xl text-staff-strong">{value}</p>
    </div>
  );
}
