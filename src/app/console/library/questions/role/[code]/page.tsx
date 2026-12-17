import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { importRoleQuestions } from "@/lib/library-actions";
import { deleteRolePaper } from "@/lib/content-actions";
import { papersForTrack } from "@/lib/papers";
import { briefingDisplayName, candidateOpenFiles, fileLinkLabel, parseFileLinks } from "@/lib/briefing-files";
import { BriefingHtml } from "@/components/BriefingHtml";
import { SubmitButton } from "@/components/SubmitButton";
import { ConfirmForm } from "@/components/ConfirmForm";

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong outline-none focus:border-staff-accent";

export default async function RoleQuestionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ saved?: string; error?: string; assessment?: string }>;
}) {
  await requireStaff("editAssessment");
  const { code } = await params;
  const { saved, error, assessment } = await searchParams;
  if (code === "COMMON") notFound();

  const track = await prisma.assessmentTrack.findUnique({ where: { code } });
  if (!track) notFound();
  if (track.paperKind === "ROUNDS") {
    return (
      <div className="w-full max-w-3xl space-y-4">
        <Link href="/console/library" className="text-sm text-staff-accent">
          All assessments
        </Link>
        <h1 className="font-serif text-4xl text-staff-strong">{track.roleName}</h1>
        <p className="text-sm leading-6 text-staff-body">
          {track.level}. This role has no online test. Keep each candidate’s interview round and
          later rounds on their candidate record.
        </p>
        <p className="text-sm">
          <Link href={`/console/library/interview/${track.code}`} className="text-staff-accent">
            Rounds for this role
          </Link>
        </p>
      </div>
    );
  }

  const papers = await papersForTrack(prisma, code);
  const selected = assessment
    ? await prisma.assessment.findUnique({
        where: { id: assessment },
        include: {
          versions: {
            include: { tasks: { include: { key: true }, orderBy: { sequence: "asc" } } },
            orderBy: { version: "desc" },
          },
        },
      })
    : null;
  const selectedVersion =
    selected?.versions.find((item) => item.status === "PUBLISHED") ??
    selected?.versions.find((item) => item.status === "DRAFT") ??
    selected?.versions[0] ??
    null;

  return (
    <div className="w-full max-w-3xl space-y-8">
      <div>
        <Link href="/console/library" className="text-sm text-staff-accent">
          All assessments
        </Link>
        <h1 className="mt-3 font-serif text-4xl text-staff-strong">{track.roleName}</h1>
        <p className="mt-2 text-sm text-staff-body">
          {track.level}. Assessments on this role stay separate. Add or delete them here.
        </p>
        {error ? <p className="mt-2 text-sm text-staff-accent">{error}</p> : null}
        {saved === "track" ? (
          <p className="mt-2 text-sm text-staff-muted">Role saved. Add an assessment next.</p>
        ) : saved ? (
          <p className="mt-2 text-sm text-staff-muted">{saved === "1" ? "Saved." : saved}</p>
        ) : null}
      </div>

      {selected && selectedVersion ? (
        <section className="space-y-4 rounded-lg border border-staff-line p-5">
          <Link
            href="/console/library"
            className="text-sm text-staff-accent"
          >
            Back to assessments
          </Link>
          <div>
            <h2 className="font-serif text-2xl text-staff-strong">{selected.name}</h2>
            <p className="mt-1 text-sm text-staff-body">
              {selectedVersion.tasks.length} tasks
              {selectedVersion.status === "PUBLISHED" && selectedVersion.tasks.length > 0
                ? " · Ready to send"
                : " · Not ready yet"}
              {selected.hasFile || parseFileLinks(selected.fileLink).length > 0
                ? " · Candidate opens files"
                : " · No files to open"}
            </p>
          </div>
          {candidateOpenFiles(selected).length > 0 || parseFileLinks(selected.fileLink).length > 0 ? (
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">Files to open</p>
              <ul className="mt-2 space-y-1 text-sm text-staff-body">
                {candidateOpenFiles(selected).map((file) => (
                  <li key={file}>{briefingDisplayName(file)}</li>
                ))}
                {parseFileLinks(selected.fileLink).map((link) => (
                  <li key={link}>
                    <a className="text-staff-accent" href={link} target="_blank" rel="noreferrer">
                      {fileLinkLabel(link)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {selectedVersion.instructions.trim() ? (
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">Briefing</p>
              <BriefingHtml text={selectedVersion.instructions} className="mt-2 text-staff-body" />
            </div>
          ) : null}
          {selectedVersion.tasks.length === 0 ? (
            <p className="text-sm text-staff-muted">
              This assessment has no tasks yet. Upload the Excel again with the same name.
            </p>
          ) : (
            <ol className="space-y-4">
              {selectedVersion.tasks.map((task) => (
                <li key={task.id} className="rounded-md border border-staff-line p-4">
                  <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                    Task {task.sequence}
                    {task.timeLimitMin ? ` · ${task.timeLimitMin} min` : ""}
                  </p>
                  <h3 className="mt-1 font-serif text-xl text-staff-strong">{task.title}</h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-staff-body">
                    {task.instructions}
                  </p>
                  {task.key?.answerKey ? (
                    <p className="mt-2 text-sm text-staff-muted">Answer key: {task.key.answerKey}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-serif text-2xl text-staff-strong">Assessments on this role</h2>
        {papers.length === 0 ? (
          <p className="text-sm text-staff-muted">No assessment yet. Add one below.</p>
        ) : (
          <ul className="space-y-3">
            {papers.map((paper) => {
              const published = paper.versions.find((item) => item.status === "PUBLISHED");
              const draft = paper.versions.find((item) => item.status === "DRAFT");
              const working = published ?? draft ?? paper.versions[0];
              const ready = Boolean(published && published.tasks.length > 0);
              return (
                <li key={paper.id} className="rounded-lg border border-staff-line p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-serif text-xl text-staff-strong">{paper.name}</p>
                      <p className="mt-1 text-sm text-staff-body">
                        {working ? `${working.tasks.length} tasks` : "No tasks yet"}
                        {ready ? " · Ready to send" : " · Not ready yet"}
                        {paper.hasFile || parseFileLinks(paper.fileLink).length > 0
                          ? " · Files to open"
                          : " · No files"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <Link
                        className="text-sm text-staff-accent"
                        href={`/console/library/questions/role/${encodeURIComponent(code)}?assessment=${paper.id}`}
                      >
                        Open
                      </Link>
                      <ConfirmForm
                        action={deleteRolePaper}
                        message={`Delete ${paper.name}?\n\nThis removes it from ${track.roleName}. Papers already sent to candidates stay as they are.`}
                      >
                        <input type="hidden" name="paperId" value={paper.id} />
                        <input type="hidden" name="trackCode" value={code} />
                        <button className="text-sm text-staff-muted">Delete</button>
                      </ConfirmForm>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <form action={importRoleQuestions} className="space-y-4 rounded-lg border border-staff-line p-5">
        <h2 className="font-serif text-2xl text-staff-strong">Add an assessment</h2>
        <p className="text-sm leading-6 text-staff-body">
          Name it, then upload its Excel. Put File_Link on the Roles sheet only when the online
          test needs a Word, Excel, or PDF link. Set Has_File to Yes only when those files are in
          the zip. Set Allow_Upload to Yes only on a task that should receive a file back. If none
          of those are set, the candidate sees no file option. Using the same name again updates
          that assessment only.
        </p>
        <input type="hidden" name="trackCode" value={code} />
        <input type="hidden" name="mode" value="add" />
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Assessment name</span>
          <input
            name="paperTitle"
            required
            placeholder={`${track.roleName} assessment 1`}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Assessment file</span>
          <input type="file" name="file" accept=".xlsx,.zip" required className={inputClass} />
        </label>
        <p className="text-sm">
          <a
            href={`/console/library/question-template?role=${code}`}
            className="text-staff-accent"
          >
            Download the Excel template
          </a>
        </p>
        <SubmitButton
          pendingText="Saving assessment…"
          className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg"
        >
          Save assessment
        </SubmitButton>
      </form>

      <p className="text-sm">
        <Link href={`/console/library/interview/${code}`} className="text-staff-accent">
          Interview questions for this role
        </Link>
      </p>
    </div>
  );
}
