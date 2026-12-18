import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { ensureDefaultRounds } from "@/lib/interview-setup";
import { ensureHiringProcess } from "@/lib/hiring-process";
import { SubmitButton } from "@/components/SubmitButton";
import {
  addInterviewQuestion,
  addInterviewRound,
  deleteInterviewQuestion,
  deleteInterviewRound,
  saveInterviewRound,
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
  const rounds = await prisma.interviewRound.findMany({
    where: { trackId: track.id },
    orderBy: { sortOrder: "asc" },
    include: { questions: { orderBy: { sortOrder: "asc" } } },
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

      {rounds.map((round) => (
        <section key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
          <form action={saveInterviewRound} className="space-y-3">
            <input type="hidden" name="code" value={code} />
            <input type="hidden" name="roundId" value={round.id} />
            <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
              Round {round.sortOrder}
            </p>
            <input name="name" defaultValue={round.name} className={inputClass} />
            <textarea
              name="purpose"
              defaultValue={round.purpose}
              rows={2}
              className={inputClass}
            />
            <SubmitButton
              pendingText="Saving…"
              className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong"
            >
              Save round
            </SubmitButton>
          </form>
          {rounds.length > 1 ? (
            <form action={deleteInterviewRound}>
              <input type="hidden" name="code" value={code} />
              <input type="hidden" name="roundId" value={round.id} />
              <button className="text-sm text-staff-accent">Remove this round</button>
            </form>
          ) : null}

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
                    <span>{question.prompt}</span>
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
              <SubmitButton
                pendingText="Adding…"
                className="rounded-md bg-staff-accent px-4 py-2 text-sm font-medium text-staff-bg"
              >
                Add question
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
