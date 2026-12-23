import Link from "next/link";
import { prisma } from "@/lib/db";
import { CandidateTable } from "@/components/CandidateTable";
import { requireStaff } from "@/lib/access";
import { can } from "@/lib/permissions";
import { ensureHrExecutiveTracks, trackLabel } from "@/lib/hr-rounds";
import { currentRoundLabel, roundsForCandidate, trackForCandidate } from "@/lib/round-pipeline";
import { ensureDefaultRounds } from "@/lib/interview-setup";
import { ensureHiringProcess, ensureHiringProcesses, ensureSysAdminTracks } from "@/lib/hiring-process";

export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const staff = await requireStaff("viewCandidates");
  await ensureHrExecutiveTracks(prisma);
  await ensureSysAdminTracks(prisma);
  await ensureHiringProcesses(prisma);
  const { q = "", status = "" } = await searchParams;
  const tracks = await prisma.assessmentTrack.findMany({
    select: { code: true, roleName: true, level: true },
  });
  const evaluator = staff.role === "EVALUATOR";
  const submittedStatuses = ["COMPLETED", "REVIEWED", "DECIDED"];
  const statusFilter =
    evaluator && !submittedStatuses.includes(status) ? "" : status;
  const candidates = await prisma.candidate.findMany({
    where: {
      AND: [
        evaluator
          ? {
              OR: [
                { status: statusFilter || { in: submittedStatuses } },
                { roundRecords: { some: { interviewerId: staff.userId } } },
                { invites: { some: { completeBy: { lt: new Date(Date.now() - 60_000) } } } },
              ],
            }
          : statusFilter
            ? { status: statusFilter }
            : {},
        q
          ? {
              OR: [
                { name: { contains: q } },
                { email: { contains: q } },
                {
                  invites: {
                    some: { assessmentVersion: { assessment: { name: { contains: q } } } },
                  },
                },
              ],
            }
          : {},
      ],
    },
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
          assessmentVersion: {
            select: {
              assessment: {
                select: {
                  name: true,
                  roleVersion: { select: { role: { select: { name: true } } } },
                },
              },
            },
          },
        },
      },
      roundRecords: { select: { roundId: true, outcome: true } },
    },
  });
  const roundRows = await Promise.all(
    candidates.map(async (candidate) => {
      const track = await trackForCandidate(prisma, candidate);
      if (!track) return [candidate.id, "—"] as const;
      await ensureHiringProcess(prisma, track);
      await ensureDefaultRounds(prisma, track.id);
      const rounds = roundsForCandidate(
        await prisma.interviewRound.findMany({
          where: { trackId: track.id },
          orderBy: { sortOrder: "asc" },
          select: { id: true, name: true, sortOrder: true, kind: true },
        }),
        candidate.invites.length > 0,
      );
      const ready =
        candidate.status === "DECIDED" ||
        candidate.attempts[0]?.status === "SUBMITTED" ||
        candidate.invites.length === 0;
      return [
        candidate.id,
        ready
          ? currentRoundLabel(
              rounds,
              candidate.roundRecords,
              candidate.status === "DECIDED",
              candidate.attempts[0]?.status === "SUBMITTED",
            )
          : "—",
      ] as const;
    }),
  );
  const currentRounds = Object.fromEntries(roundRows);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-staff-muted">People</p>
          <h1 className="mt-2 font-serif text-4xl text-staff-strong">Candidates</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-staff-body">
            {evaluator
              ? "People who have submitted a test. Open a record to read the work and score it."
              : "Everyone invited, in progress, or decided. Open a record to see their paper, scores, and decision."}
          </p>
        </div>
        {can(staff.role, "invite") ? (
          <Link
            href="/console/candidates/new"
            className="rounded-md bg-staff-accent px-4 py-2 text-sm font-medium text-staff-bg"
          >
            Invite candidate
          </Link>
        ) : null}
      </div>

      <form className="flex flex-wrap gap-3" action="/console/candidates">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name, email, or role"
          className="min-w-56 flex-1 rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent"
        />
        <select
          name="status"
          defaultValue={statusFilter}
          className="rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong"
        >
          <option value="">{evaluator ? "Submitted tests" : "All statuses"}</option>
          {evaluator ? null : (
            <>
              <option value="INVITED">Invited</option>
              <option value="IN_PROGRESS">In progress</option>
            </>
          )}
          <option value="COMPLETED">Awaiting review</option>
          <option value="REVIEWED">Reviewed</option>
          <option value="DECIDED">Decided</option>
        </select>
        <button className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong">
          Filter
        </button>
      </form>

      <p className="text-sm text-staff-muted">{candidates.length} people</p>
      <CandidateTable
        candidates={candidates.map((candidate) => {
          const track = tracks.find((item) => item.code === candidate.trackCode);
          return {
            ...candidate,
            roleLabel: track ? trackLabel(track) : undefined,
            currentRound: currentRounds[candidate.id],
          };
        })}
      />
    </div>
  );
}
