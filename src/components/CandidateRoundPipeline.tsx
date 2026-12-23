import {
  addCandidateFollowUp,
  deleteCandidateFollowUp,
  saveCandidateRound,
} from "@/lib/interview-actions";
import { roundOutcomeLabel } from "@/lib/hr-rounds";
import { currentRoundLabel } from "@/lib/round-pipeline";
import { RoundFeedbackFields, SuggestedRoundQuestions } from "@/components/RoundFeedbackFields";
import type { SuggestedQuestion } from "@/lib/suggested-questions";

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent";

type Criterion = {
  id: string;
  label: string;
  maxScore: number | null;
  guidance: string;
};

type Round = {
  id: string;
  sortOrder: number;
  name: string;
  purpose: string;
  kind: string;
  durationMin: number | null;
  guidance: string;
  questions: { id: string; prompt: string }[];
  criteria: Criterion[];
};

type RecordRow = {
  roundId: string;
  notes: string;
  outcome: string;
  rating: number | null;
  dataJson?: string;
  interviewerId: string | null;
  interviewerName: string;
  recordedAt: Date | null;
  interviewer: { name: string } | null;
  criterionScores: { criterionId: string; score: number | null }[];
};

export function CandidateRoundPipeline({
  candidateId,
  rounds,
  records,
  decided,
  suggestions,
  assessment,
  files = [],
}: {
  candidateId: string;
  rounds: Round[];
  records: RecordRow[];
  decided: boolean;
  suggestions: Map<string, SuggestedQuestion[]>;
  files?: { id: string; fileName: string; fileUrl: string; access: string }[];
  assessment: {
    attemptId: string;
    submitted: boolean;
    testScore: number | null;
    followUps: { id: string; prompt: string; source: string }[];
  } | null;
}) {
  const current = currentRoundLabel(rounds, records, decided, Boolean(assessment?.submitted));
  const hasAssessmentRound = rounds.some((round) => round.kind === "ASSESSMENT");
  const reviewRoundId = assessment
    ? (rounds.find((round) => round.kind === "ASSESSMENT_REVIEW") ??
        rounds.find(
          (round) => round.kind !== "ASSESSMENT" && /assessment review/i.test(round.name),
        ) ??
        rounds.find((round) => round.kind !== "ASSESSMENT"))?.id
    : undefined;
  const stopped = rounds.some((round) => {
    const outcome = records.find((item) => item.roundId === round.id)?.outcome;
    return outcome === "REJECT" || outcome === "DO_NOT_ADVANCE";
  });

  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-serif text-2xl text-staff-strong">Interview rounds</h2>
        <p className="mt-2 text-sm text-staff-body">Current round: {current}</p>
        <p className="mt-1 text-sm text-staff-muted">
          Enter the interviewer name, then record the feedback and recommendation. Proceed moves this
          candidate to the next round. Hold stays on this round. Reject stops the pipeline. The
          final hiring decision stays with admin.
        </p>
      </div>
      {rounds.map((round, index) => {
        const record = records.find((item) => item.roundId === round.id);
        const suggested = suggestions.get(round.id) ?? [];
        const earlierRejected = rounds.some((item) => {
          if (item.sortOrder >= round.sortOrder) return false;
          const outcome = records.find((row) => row.roundId === item.id)?.outcome;
          return outcome === "REJECT" || outcome === "DO_NOT_ADVANCE";
        });
        return (
          <article key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                Round {index + 1}
              </p>
              <h3 className="mt-1 font-serif text-xl text-staff-strong">{round.name}</h3>
              {round.purpose ? (
                <p className="mt-2 text-sm leading-6 text-staff-body">{round.purpose}</p>
              ) : null}
              {round.kind === "ASSESSMENT" ? (
                <div className="mt-2 space-y-1 text-sm text-staff-body">
                  <p>
                    Assessment status: {assessment?.submitted ? "Submitted" : "Not submitted yet"}
                  </p>
                  {assessment?.submitted ? (
                    <p>
                      Overall assessment score:{" "}
                      {assessment.testScore == null ? "Waiting for marking" : `${assessment.testScore}%`}
                    </p>
                  ) : null}
                  <p className="text-staff-muted">
                    The candidate’s answers, the sample answers, Claude draft, and Mark written answers are
                    shown above on this record.
                  </p>
                </div>
              ) : (
                <>
              <p className="mt-2 text-sm text-staff-body">
                Interviewer: {record?.interviewerName || record?.interviewer?.name || "Not assigned"}
              </p>
              {record?.outcome ? (
                <p className="mt-1 text-sm text-staff-strong">
                  Saved recommendation: {roundOutcomeLabel(record.outcome)}
                  {record.rating != null ? ` · Rating ${record.rating}` : ""}
                </p>
              ) : (
                <p className="mt-1 text-sm text-staff-muted">Not recorded yet.</p>
              )}
                </>
              )}
            </div>
            {round.kind === "ASSESSMENT" ? null : (
            <>
            {round.id === reviewRoundId ? (
              <div className="space-y-2">
                <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                  Candidate file
                </p>
                {files.length === 0 ? (
                  <p className="text-sm text-staff-muted">
                    No Google Sheet or Doc was created for this candidate.
                  </p>
                ) : (
                  files.map((file) => (
                    <div key={file.id} className="flex flex-wrap items-center gap-3">
                      <p className="text-sm text-staff-body">
                        {file.fileName || "Candidate file"}
                        <span className="text-staff-muted">
                          {" "}
                          · {file.access === "VIEW" ? "View-only" : "Edit access"}
                        </span>
                      </p>
                      {file.fileUrl ? (
                        <a
                          className="rounded-md border border-staff-accent px-4 py-2 text-sm text-staff-accent"
                          href={file.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open
                        </a>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}
            {round.questions.length > 0 || suggested.length > 0 || (round.id === reviewRoundId && assessment) ? (
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                  {round.id === reviewRoundId && assessment && hasAssessmentRound
                    ? "Questions you can ask about the assessment (optional)"
                    : "Use in this round"}
                </p>
                {round.id === reviewRoundId && assessment && hasAssessmentRound ? (
                  <p className="mt-1 text-sm text-staff-muted">
                    Ask any of these if you want the candidate to explain an answer from the assessment.
                  </p>
                ) : null}
                {round.questions.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-staff-body">
                    {round.questions.map((question) => (
                      <li key={question.id}>{question.prompt}</li>
                    ))}
                  </ul>
                ) : null}
                <SuggestedRoundQuestions questions={suggested} />
                {round.id === reviewRoundId && assessment && assessment.followUps.length > 0 ? (
                  <div className="mt-3">
                    <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                      Follow-ups from this assessment
                    </p>
                    <ul className="mt-2 space-y-2 text-sm text-staff-body">
                      {assessment.followUps.map((item) => (
                        <li key={item.id} className="flex items-start justify-between gap-3">
                          <span>{item.prompt}</span>
                          {item.source === "MANUAL" ? (
                            <form action={deleteCandidateFollowUp}>
                              <input type="hidden" name="candidateId" value={candidateId} />
                              <input type="hidden" name="followUpId" value={item.id} />
                              <button className="text-staff-accent">Remove</button>
                            </form>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {round.id === reviewRoundId && assessment ? (
                  <form action={addCandidateFollowUp} className="mt-3 space-y-2">
                    <input type="hidden" name="candidateId" value={candidateId} />
                    <input type="hidden" name="attemptId" value={assessment.attemptId} />
                    <textarea
                      name="prompt"
                      required
                      rows={2}
                      placeholder="Add a question about this candidate’s assessment"
                      className={inputClass}
                    />
                    <button className="rounded-md border border-staff-accent px-4 py-2 text-sm text-staff-accent">
                      Add question
                    </button>
                  </form>
                ) : null}
              </div>
            ) : null}
            {earlierRejected && stopped ? (
              <p className="text-sm text-staff-muted">
                An earlier round was rejected, so this pipeline has stopped.
              </p>
            ) : (
              <form action={saveCandidateRound} className="space-y-3">
                <input type="hidden" name="candidateId" value={candidateId} />
                <input type="hidden" name="roundId" value={round.id} />
                <RoundFeedbackFields
                  interviewerName={record?.interviewerName || record?.interviewer?.name || ""}
                  rating={record?.rating ?? null}
                  notes={record?.notes ?? ""}
                  outcome={record?.outcome ?? ""}
                  guidance={round.guidance}
                  durationMin={round.durationMin}
                  criteria={round.criteria.map((criterion) => ({
                    ...criterion,
                    score:
                      record?.criterionScores.find((item) => item.criterionId === criterion.id)?.score ??
                      null,
                  }))}
                />
                <button className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg">
                  Save round
                </button>
              </form>
            )}
            </>
            )}
          </article>
        );
      })}
    </section>
  );
}
