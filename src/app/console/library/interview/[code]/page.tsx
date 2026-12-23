import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { ensureDefaultRounds, isFixedAssessmentRound, trackHasOnlineAssessment } from "@/lib/interview-setup";
import { ensureHiringProcess } from "@/lib/hiring-process";
import { SubmitButton } from "@/components/SubmitButton";
import {
  addInterviewQuestion,
  addInterviewRound,
  addRoundCriterion,
  deleteInterviewQuestion,
  deleteInterviewRound,
  deleteRoundCriterion,
  moveInterviewRound,
  saveInterviewRound,
  saveRoundCriterion,
} from "@/lib/interview-actions";

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2.5 text-staff-strong outline-none focus:border-staff-accent";

export default async function InterviewSetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  await requireStaff("editAssessment");
  const { code } = await params;
  const query = await searchParams;
  const track = await prisma.assessmentTrack.findUnique({ where: { code } });
  if (!track) notFound();
  await ensureHiringProcess(prisma, track);
  await ensureDefaultRounds(prisma, track.id);
  const hasAssessment = await trackHasOnlineAssessment(prisma, track);
  const rounds = await prisma.interviewRound.findMany({
    where: { trackId: track.id },
    orderBy: { sortOrder: "asc" },
    include: {
      questions: { orderBy: { sortOrder: "asc" } },
      criteria: { orderBy: { sortOrder: "asc" } },
    },
  });

  return (
    <div className="w-full space-y-6">
      <div>
        <Link href="/console/library" className="text-sm text-staff-accent">
          Back to assessments
        </Link>
        <h1 className="mt-3 font-serif text-4xl text-staff-strong">{track.roleName}</h1>
        <p className="mt-2 text-sm leading-6 text-staff-body">
          {track.level}. These are the interview rounds for this role. Rename a round, say what it
          should settle, and add questions. Any staff member can do this for any role. Text already
          filled in can be changed.
        </p>
        <p className="mt-2 text-sm leading-6 text-staff-body">
          {hasAssessment
            ? "This role has an assessment, so Round 1 is Assessment and Round 2 is Assessment review. Those two stay fixed. Add any further rounds after them. A candidate given the assessment gets these two rounds first. A candidate added with no assessment gets only the other rounds."
            : "This role has no assessment yet, so add the rounds this role needs. If an assessment is added later, Assessment and Assessment review are placed first. Candidates given that assessment see those two rounds and then the rounds you added. Candidates with no assessment see only the rounds you added."}
        </p>
        {rounds.length === 0 ? (
          <p className="mt-2 text-sm text-staff-muted">No rounds yet. Add the first round below.</p>
        ) : null}
        <p className="mt-2 text-sm">
          <Link href={`/console/library/questions/role/${track.code}`} className="text-staff-accent">
            Add an assessment for this role
          </Link>
        </p>
        {query.error ? <p className="mt-2 text-sm text-staff-accent">{query.error}</p> : null}
        {query.saved ? (
          <p className="mt-2 text-sm text-staff-muted">Interview setup saved.</p>
        ) : null}
      </div>

      {rounds.map((round, index) => (
        <section key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
          <form action={saveInterviewRound} className="space-y-3">
            <input type="hidden" name="code" value={code} />
            <input type="hidden" name="roundId" value={round.id} />
            <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
              Round {round.sortOrder}
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Round name</span>
              {hasAssessment && isFixedAssessmentRound(round.kind) ? (
                <>
                  <input type="hidden" name="name" value={round.name} />
                  <p className="text-sm text-staff-strong">{round.name}</p>
                  <p className="text-xs text-staff-muted">This round stays while the role has an assessment.</p>
                </>
              ) : (
                <input name="name" defaultValue={round.name} className={inputClass} />
              )}
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Purpose</span>
              <textarea
                name="purpose"
                defaultValue={round.purpose}
                rows={2}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Duration in minutes (optional)</span>
              <input
                name="durationMin"
                type="number"
                min={1}
                defaultValue={round.durationMin ?? ""}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Guidance for the interviewer</span>
              <textarea name="guidance" defaultValue={round.guidance} rows={2} className={inputClass} />
            </label>
            <SubmitButton
              pendingText="Saving…"
              className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
            >
              Save round
            </SubmitButton>
          </form>
          {hasAssessment && isFixedAssessmentRound(round.kind) ? null : (
          <>
          <div className="flex flex-wrap gap-4">
            {index > 0 && !(hasAssessment && isFixedAssessmentRound(rounds[index - 1]?.kind ?? "")) ? (
              <form action={moveInterviewRound}>
                <input type="hidden" name="code" value={code} />
                <input type="hidden" name="roundId" value={round.id} />
                <input type="hidden" name="direction" value="up" />
                <button className="text-sm text-staff-accent">Move up</button>
              </form>
            ) : null}
            {index < rounds.length - 1 ? (
              <form action={moveInterviewRound}>
                <input type="hidden" name="code" value={code} />
                <input type="hidden" name="roundId" value={round.id} />
                <input type="hidden" name="direction" value="down" />
                <button className="text-sm text-staff-accent">Move down</button>
              </form>
            ) : null}
          </div>
          {rounds.length > 1 || hasAssessment ? (
            <form action={deleteInterviewRound}>
              <input type="hidden" name="code" value={code} />
              <input type="hidden" name="roundId" value={round.id} />
              <button className="text-sm text-staff-accent">Remove this round</button>
            </form>
          ) : null}
          </>
          )}

          <div className="space-y-2">
            <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
              Suggested questions
            </p>
            {round.questions.length === 0 ? (
              <p className="text-sm text-staff-muted">No suggested questions yet.</p>
            ) : (
              <ul className="space-y-2">
                {round.questions.map((question) => (
                  <li
                    key={question.id}
                    className="flex items-start justify-between gap-3 rounded-md border border-staff-line px-3 py-2 text-sm text-staff-body"
                  >
                    <span>
                      {question.prompt}
                      {question.skillTag ? (
                        <span className="block text-xs text-staff-muted">Skill: {question.skillTag}</span>
                      ) : null}
                    </span>
                    <form action={deleteInterviewQuestion}>
                      <input type="hidden" name="code" value={code} />
                      <input type="hidden" name="questionId" value={question.id} />
                      <button className="text-staff-accent">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <form action={addInterviewQuestion} className="space-y-2">
              <input type="hidden" name="code" value={code} />
              <input type="hidden" name="roundId" value={round.id} />
              <textarea
                name="prompt"
                required
                rows={2}
                placeholder="Add a suggested question for this round"
                className={inputClass}
              />
              <input
                name="skillTag"
                placeholder="Skill or task tag, optional"
                className={inputClass}
              />
              <SubmitButton
                pendingText="Adding…"
                className="rounded-md bg-staff-accent px-4 py-2 text-sm font-medium text-staff-bg"
              >
                Add question
              </SubmitButton>
            </form>
          </div>

          <div className="space-y-2">
            <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
              Criteria (optional, guidance only)
            </p>
            {round.criteria.length === 0 ? (
              <p className="text-sm text-staff-muted">No criteria for this round.</p>
            ) : (
              <ul className="space-y-3">
                {round.criteria.map((criterion) => (
                  <li key={criterion.id} className="space-y-2 rounded-md border border-staff-line p-3">
                    <form action={saveRoundCriterion} className="space-y-2">
                      <input type="hidden" name="code" value={code} />
                      <input type="hidden" name="criterionId" value={criterion.id} />
                      <input name="label" defaultValue={criterion.label} className={inputClass} />
                      <div className="grid gap-2 md:grid-cols-2">
                        <input
                          name="maxScore"
                          type="number"
                          min={1}
                          step="any"
                          defaultValue={criterion.maxScore ?? ""}
                          placeholder="Maximum score, optional"
                          className={inputClass}
                        />
                        <input
                          name="skillTag"
                          defaultValue={criterion.skillTag}
                          placeholder="Skill tag, optional"
                          className={inputClass}
                        />
                      </div>
                      <input
                        name="guidance"
                        defaultValue={criterion.guidance}
                        placeholder="Guidance note, for example minimum 24/30"
                        className={inputClass}
                      />
                      <button className="text-sm text-staff-accent">Save criterion</button>
                    </form>
                    <form action={deleteRoundCriterion}>
                      <input type="hidden" name="code" value={code} />
                      <input type="hidden" name="criterionId" value={criterion.id} />
                      <button className="text-sm text-staff-muted">Remove criterion</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <form action={addRoundCriterion} className="space-y-2">
              <input type="hidden" name="code" value={code} />
              <input type="hidden" name="roundId" value={round.id} />
              <input name="label" required placeholder="Criterion name" className={inputClass} />
              <div className="grid gap-2 md:grid-cols-2">
                <input
                  name="maxScore"
                  type="number"
                  min={1}
                  step="any"
                  placeholder="Maximum score, optional"
                  className={inputClass}
                />
                <input name="skillTag" placeholder="Skill tag, optional" className={inputClass} />
              </div>
              <input
                name="guidance"
                placeholder="Guidance note, for example minimum 24/30"
                className={inputClass}
              />
              <SubmitButton
                pendingText="Adding…"
                className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
              >
                Add criterion
              </SubmitButton>
            </form>
          </div>
        </section>
      ))}

      <section className="space-y-3 rounded-lg border border-staff-line p-5">
        <h2 className="font-serif text-2xl text-staff-strong">Add a round</h2>
        <form action={addInterviewRound} className="space-y-3">
          <input type="hidden" name="code" value={code} />
          <input name="name" required placeholder="For example: Round 3 · Founder interview" className={inputClass} />
          <textarea
            name="purpose"
            rows={2}
            placeholder="What this round should settle"
            className={inputClass}
          />
          <input
            name="durationMin"
            type="number"
            min={1}
            placeholder="Duration in minutes, optional"
            className={inputClass}
          />
          <textarea
            name="guidance"
            rows={2}
            placeholder="Guidance for the interviewer, optional"
            className={inputClass}
          />
          <SubmitButton
            pendingText="Adding…"
            className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg"
          >
            Add round
          </SubmitButton>
        </form>
      </section>
    </div>
  );
}
