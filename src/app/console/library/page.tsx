import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { addTrack, saveTrackDetails } from "@/lib/library-actions";
import { deleteRolePaper } from "@/lib/content-actions";
import { ensureDefaultRoundsForTracks } from "@/lib/interview-setup";
import { ensureAssessmentInvitePapers, papersForTrack } from "@/lib/papers";
import { ensureHrExecutiveTracks } from "@/lib/hr-rounds";
import { ensureHiringProcesses, ensureSysAdminTracks } from "@/lib/hiring-process";
import { parseFileLinks } from "@/lib/briefing-files";
import { SubmitButton } from "@/components/SubmitButton";
import { ConfirmForm } from "@/components/ConfirmForm";

export const maxDuration = 60;

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong outline-none focus:border-staff-accent";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ imported?: string; error?: string; saved?: string }>;
}) {
  await requireStaff("editAssessment");
  const query = await searchParams;
  await ensureHrExecutiveTracks(prisma);
  await ensureSysAdminTracks(prisma);
  await ensureAssessmentInvitePapers(prisma);
  await ensureHiringProcesses(prisma);
  const tracks = await prisma.assessmentTrack.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ roleName: "asc" }, { level: "asc" }],
  });
  await ensureDefaultRoundsForTracks(
    prisma,
    tracks.map((track) => track.id),
  );
  const papersByTrack = Object.fromEntries(
    await Promise.all(
      tracks.map(async (track) => [track.code, await papersForTrack(prisma, track.code)] as const),
    ),
  );
  const roundCounts = Object.fromEntries(
    (
      await prisma.interviewRound.groupBy({
        by: ["trackId"],
        _count: { _all: true },
      })
    ).map((row) => [row.trackId, row._count._all]),
  );

  return (
    <div className="w-full max-w-3xl space-y-8">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-staff-muted">Staff</p>
        <h1 className="mt-2 font-serif text-4xl text-staff-strong">Assessments</h1>
        <p className="mt-3 text-sm leading-6 text-staff-body">
          Every role can have an online assessment and interview rounds. Any staff member can add
          either one. A role does not have to choose only one, and it does not need a prepared
          description first. If a role has an assessment, Assessment and Assessment review stay as
          the first two rounds. If a role has no assessment, add the rounds yourself.
        </p>
      </div>

      {query.error ? <p className="text-sm text-staff-accent">{query.error}</p> : null}
      {query.saved === "track" ? (
        <p className="text-sm text-staff-muted">Role saved. Add an assessment for that role next.</p>
      ) : query.saved ? (
        <p className="text-sm text-staff-muted">{query.saved === "1" ? "Saved." : query.saved}</p>
      ) : null}

      <section className="space-y-4">
        {tracks.length === 0 ? (
          <p className="text-sm text-staff-muted">No roles yet. Add a role below.</p>
        ) : (
          tracks.map((track) => {
            const papers = papersByTrack[track.code] ?? [];
            const roundCount = roundCounts[track.id] ?? 0;
            return (
              <article key={track.id} className="space-y-4 rounded-lg border border-staff-line p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-2xl text-staff-strong">{track.roleName}</h2>
                    {track.level ? <p className="mt-1 text-sm text-staff-body">{track.level}</p> : null}
                    {track.description ? (
                      <p className="mt-2 max-w-xl whitespace-pre-wrap text-sm text-staff-body">{track.description}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <Link
                      className="text-sm text-staff-accent"
                      href={`/console/library/questions/role/${track.code}`}
                    >
                      Add assessment
                    </Link>
                    <Link
                      className="text-sm text-staff-accent"
                      href={`/console/library/interview/${track.code}`}
                    >
                      Rounds
                    </Link>
                  </div>
                </div>
                <p className="text-sm text-staff-body">
                  {roundCount === 0
                    ? "No rounds yet."
                    : `${roundCount} ${roundCount === 1 ? "round" : "rounds"}.`}{" "}
                  Open Rounds to rename them or add another.
                </p>
                <details className="rounded-md border border-staff-line p-4">
                  <summary className="cursor-pointer text-sm text-staff-accent">Edit role</summary>
                  <form action={saveTrackDetails} className="mt-3 space-y-3">
                    <input type="hidden" name="code" value={track.code} />
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="block space-y-1.5">
                        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Role name</span>
                        <input name="roleName" required defaultValue={track.roleName} className={inputClass} />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Level (optional)</span>
                        <input
                          name="level"
                          defaultValue={track.level}
                          placeholder="For example Junior or Experienced"
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <label className="block space-y-1.5">
                      <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Description</span>
                      <textarea name="description" rows={3} defaultValue={track.description} className={inputClass} />
                    </label>
                    <SubmitButton
                      pendingText="Saving role…"
                      className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
                    >
                      Save role
                    </SubmitButton>
                  </form>
                </details>
                {papers.length === 0 ? (
                  <p className="text-sm text-staff-muted">No assessment uploaded for this role yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {papers.map((paper) => {
                      const published = paper.versions.find((item) => item.status === "PUBLISHED");
                      const draft = paper.versions.find((item) => item.status === "DRAFT");
                      const working = published ?? draft ?? paper.versions[0];
                      const ready = Boolean(published && published.tasks.length > 0);
                      return (
                        <li key={paper.id} className="rounded-md border border-staff-line p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-serif text-xl text-staff-strong">{paper.name}</p>
                              <p className="mt-1 text-sm text-staff-body">
                                {working ? `${working.tasks.length} tasks` : "No tasks yet"}
                                {ready ? " · Ready to send" : " · Not ready yet"}
                                {paper.hasFile || parseFileLinks(paper.fileLink).length > 0
                                  ? " · Files to open"
                                  : " · No files"}
                                {paper.needsBlankSheet ? " · Blank Excel" : ""}
                                {paper.needsBlankDoc ? " · Blank Word" : ""}
                                {paper.needsUpload ? " · Upload" : ""}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                              <Link
                                className="text-sm text-staff-accent"
                                href={`/console/library/questions/role/${encodeURIComponent(track.code)}?assessment=${paper.id}`}
                              >
                                Open
                              </Link>
                              <ConfirmForm
                                action={deleteRolePaper}
                                message={`Delete ${paper.name}?\n\nThis removes it from ${track.roleName}. Papers already sent to candidates stay as they are.`}
                              >
                                <input type="hidden" name="paperId" value={paper.id} />
                                <input type="hidden" name="trackCode" value={track.code} />
                                <input type="hidden" name="returnTo" value="/console/library" />
                                <button className="text-sm text-staff-muted">Delete</button>
                              </ConfirmForm>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
            );
          })
        )}
      </section>

      <form action={addTrack} className="space-y-3 rounded-lg border border-staff-line p-5">
        <h2 className="font-serif text-2xl text-staff-strong">Add a role</h2>
        <p className="text-sm leading-6 text-staff-body">
          Use this for a new job. After saving, add an assessment, rounds, or both.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <input name="roleName" required placeholder="Role name, for example Operations Manager" className={inputClass} />
          <input name="level" placeholder="Level, optional, for example Experienced" className={inputClass} />
          <input name="code" required placeholder="Code, for example TR-OM-AI" className={inputClass} />
          <input type="hidden" name="paperKind" value="ASSESSMENT" />
        </div>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Description</span>
          <textarea name="description" rows={3} placeholder="Optional description of the role" className={inputClass} />
        </label>
        <SubmitButton
          pendingText="Saving role…"
          className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg"
        >
          Save role
        </SubmitButton>
      </form>
    </div>
  );
}
