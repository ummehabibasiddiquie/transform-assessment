import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { importRoleQuestions, saveAssessmentTemplate } from "@/lib/library-actions";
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
          {track.level}. Add an online assessment here. Any staff member can do this for any role.
        </p>
        {error ? <p className="mt-2 text-sm text-staff-accent">{error}</p> : null}
        {saved === "track" ? (
          <p className="mt-2 text-sm text-staff-strong">Role saved. Add an assessment next.</p>
        ) : saved ? (
          <p className="mt-2 text-sm text-staff-strong">
            {saved === "1" ? "Assessment saved." : `Assessment saved. ${saved}`}
          </p>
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
          <form action={saveAssessmentTemplate} className="space-y-2">
            <input type="hidden" name="assessmentId" value={selected.id} />
            <input type="hidden" name="trackCode" value={code} />
            <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
              Blank Excel or Word file for each candidate
            </p>
            <label className="flex items-start gap-2 text-sm text-staff-body">
              <input
                type="checkbox"
                name="needsBlankSheet"
                defaultChecked={selected.needsBlankSheet}
                className="mt-1"
              />
              <span>This assessment needs a blank Excel file</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-staff-body">
              <input
                type="checkbox"
                name="needsBlankDoc"
                defaultChecked={selected.needsBlankDoc}
                className="mt-1"
              />
              <span>This assessment needs a blank Word file</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-staff-body">
              <input
                type="checkbox"
                name="needsUpload"
                defaultChecked={
                  selected.needsUpload || selectedVersion.tasks.some((task) => task.allowUpload)
                }
                className="mt-1"
              />
              <span>This assessment needs the candidate to upload a zip or document</span>
            </label>
            <p className="text-sm text-staff-muted">
              Tick a blank Excel or Word box only when the candidate must work in that given file.
              A new blank file is created for each candidate. File upload is not used then. Tick the
              upload box when the candidate should send work back as a zip, Word, Excel, PDF, or CSV.
              Leave the blank-file boxes empty for that. If no task already asks for a file, the
              upload box appears on the last task.
            </p>
            <SubmitButton
              pendingText="Saving…"
              className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
            >
              Save file choice
            </SubmitButton>
          </form>
          {selectedVersion.instructions.trim() ? (
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">Briefing</p>
              <BriefingHtml text={selectedVersion.instructions} className="mt-2 text-staff-body" />
            </div>
          ) : null}
          {selectedVersion.tasks.length === 0 ? (
            <p className="text-sm text-staff-muted">
              This assessment has no tasks yet. Delete it and add a new assessment with a different name.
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
                  {task.allowUpload && !selected.needsBlankSheet && !selected.needsBlankDoc ? (
                    <p className="mt-2 text-sm text-staff-muted">The candidate can upload a zip or document on this task.</p>
                  ) : null}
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
                        {paper.needsBlankSheet ? " · Blank Excel" : ""}
                        {paper.needsBlankDoc ? " · Blank Word" : ""}
                        {paper.needsUpload ? " · Upload" : ""}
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
          the zip. Tick the upload box when the candidate must send work back as a zip or document.
          If this assessment needs a blank Excel or Word file, those tasks are done in the given
          file and upload is not used. If none of those are set, the candidate sees no file option.
          Each assessment on this role needs its own name. A name already used on this role cannot
          be added again.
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
        <fieldset className="space-y-2">
          <legend className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Blank Excel or Word file for each candidate
          </legend>
          <label className="flex items-start gap-2 text-sm text-staff-body">
            <input type="checkbox" name="needsBlankSheet" className="mt-1" />
            <span>This assessment needs a blank Excel file</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-staff-body">
            <input type="checkbox" name="needsBlankDoc" className="mt-1" />
            <span>This assessment needs a blank Word file</span>
          </label>
          <p className="text-sm text-staff-muted">
            Tick these only when the candidate must work in an Excel or Word file. Each candidate
            receives a new blank file. The file from an earlier candidate is not reused. Tasks that need
            a working file are done in that given file. File upload is not used.
          </p>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Zip or document upload from the candidate
          </legend>
          <label className="flex items-start gap-2 text-sm text-staff-body">
            <input type="checkbox" name="needsUpload" className="mt-1" />
            <span>This assessment needs the candidate to upload a zip or document</span>
          </label>
          <p className="text-sm text-staff-muted">
            Tick this when the candidate should send work back. The upload box appears on the last
            task, unless the Excel already sets Allow_Upload on a task. Leave the blank Excel and
            Word boxes empty. Each file can be a zip, Word, Excel, PDF, or CSV, up to 15 MB.
          </p>
        </fieldset>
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
          Rounds for this role
        </Link>
      </p>
    </div>
  );
}
