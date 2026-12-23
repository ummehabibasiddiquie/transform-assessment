import Link from "next/link";
import { recordDecision } from "@/lib/actions";
import { saveCandidateRound } from "@/lib/interview-actions";
import { currentRoundLabel } from "@/lib/round-pipeline";
import { roundOutcomeLabel, trackLabel } from "@/lib/hr-rounds";
import { RoundFeedbackFields, SuggestedRoundQuestions } from "@/components/RoundFeedbackFields";
import { CandidateFiles } from "@/components/CandidateFiles";
import { formatIndiaDateTime } from "@/lib/dates";
import { can } from "@/lib/permissions";
import type { StaffSession } from "@/lib/auth";
import type { SuggestedQuestion } from "@/lib/suggested-questions";

function decisionLabel(outcome: string) {
  if (outcome === "STRONG_HIRE" || outcome === "HIRE") return "Hire";
  if (outcome === "HOLD") return "Hold";
  if (outcome === "NO_HIRE") return "No Hire";
  return outcome;
}

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent";

type Round = {
  id: string;
  sortOrder: number;
  name: string;
  purpose: string;
  kind: string;
  durationMin: number | null;
  guidance: string;
  questions: { id: string; prompt: string }[];
  criteria: { id: string; label: string; maxScore: number | null; guidance: string }[];
};

type RecordRow = {
  roundId: string;
  notes: string;
  dataJson: string;
  outcome: string;
  rating: number | null;
  interviewerId: string | null;
  interviewerName: string;
  recordedAt: Date | null;
  interviewer: { name: string } | null;
  criterionScores: { criterionId: string; score: number | null }[];
};

export function CandidateRoundsRecord({
  candidate,
  track,
  rounds,
  records,
  decision,
  staff,
  saved,
  error,
  suggestions,
  files,
}: {
  candidate: { id: string; name: string; email: string; status: string; createdAt: Date };
  track: { code: string; roleName: string; level: string };
  rounds: Round[];
  records: RecordRow[];
  decision: { outcome: string; rationale: string; decidedBy: { name: string } } | null;
  staff: StaffSession;
  saved?: string;
  error?: string;
  suggestions: Map<string, SuggestedQuestion[]>;
  files: { id: string; fileName: string; fileUrl: string; access: string }[];
}) {
  const canDecide = can(staff.role, "decide");
  const current = currentRoundLabel(rounds, records, Boolean(decision) || candidate.status === "DECIDED");

  return (
    <div className="space-y-8">
      <div>
        <Link href="/console/candidates" className="text-sm text-staff-accent">
          All candidates
        </Link>
        <p className="mt-4 text-xs uppercase tracking-[0.2em] text-staff-muted">Candidate</p>
        <h1 className="mt-2 font-serif text-4xl text-staff-strong">{candidate.name}</h1>
        <p className="mt-2 text-base text-staff-accent">Role: {trackLabel(track)}</p>
        <p className="mt-2 text-sm text-staff-body">
          {candidate.email} · Added {formatIndiaDateTime(candidate.createdAt)} · No online test.
          Keep each hiring stage on this record, in the order on this page.
        </p>
        <p className="mt-2 text-sm text-staff-muted">
          Proceed moves to the next round. Hold stays on this round. Reject stops the pipeline.
        </p>
        {error ? <p className="mt-2 text-sm text-staff-accent">{error}</p> : null}
        {saved === "round" ? (
          <p className="mt-2 text-sm text-staff-muted">Round saved for this candidate.</p>
        ) : null}
        {saved === "proceed" ? (
          <p className="mt-2 text-sm text-staff-muted">
            Round saved. This candidate moves to the next round.
          </p>
        ) : null}
        {saved === "assign" ? (
          <p className="mt-2 text-sm text-staff-muted">Interviewer assigned for this round.</p>
        ) : null}
        <p className="mt-2 text-sm text-staff-strong">Current round: {current}</p>
      </div>

      <CandidateFiles files={files} />

      {rounds.length === 0 ? (
        <p className="text-sm text-staff-body">
          This candidate has no online assessment, and this role has no other interview rounds yet.
          Add those rounds on the role.
        </p>
      ) : null}
      {rounds.map((round, index) => {
        const record = records.find((item) => item.roundId === round.id);
        const suggested = suggestions.get(round.id) ?? [];
        const earlierRejected = rounds.some((item) => {
          if (item.sortOrder >= round.sortOrder) return false;
          const outcome = records.find((row) => row.roundId === item.id)?.outcome;
          return outcome === "REJECT" || outcome === "DO_NOT_ADVANCE";
        });
        return (
          <section key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                Round {index + 1}
              </p>
              <h2 className="mt-1 font-serif text-2xl text-staff-strong">{round.name}</h2>
              {round.purpose ? (
                <p className="mt-2 text-sm leading-6 text-staff-body">{round.purpose}</p>
              ) : null}
              <p className="mt-2 text-sm text-staff-body">
                Interviewer: {record?.interviewerName || record?.interviewer?.name || "Not assigned"}
              </p>
              {record?.outcome ? (
                <p className="mt-2 text-sm text-staff-strong">
                  Saved recommendation: {roundOutcomeLabel(record.outcome)}
                  {record.rating != null ? ` · Rating ${record.rating}` : ""}
                </p>
              ) : (
                <p className="mt-2 text-sm text-staff-muted">Not recorded yet.</p>
              )}
            </div>
            {round.questions.length > 0 || suggested.length > 0 ? (
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                  Use in this round
                </p>
                {round.questions.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-staff-body">
                    {round.questions.map((question) => (
                      <li key={question.id}>{question.prompt}</li>
                    ))}
                  </ul>
                ) : null}
                <SuggestedRoundQuestions questions={suggested} />
              </div>
            ) : null}

            {earlierRejected ? (
              <p className="text-sm text-staff-muted">
                An earlier round was rejected, so this pipeline has stopped.
              </p>
            ) : canDecide || can(staff.role, "viewCandidates") ? (
              <form action={saveCandidateRound} className="space-y-4">
                <input type="hidden" name="candidateId" value={candidate.id} />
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
                  Save {round.name.toLowerCase()}
                </button>
              </form>
            ) : record ? (
              <div className="space-y-2 text-sm text-staff-body">
                {record.notes ? <p className="whitespace-pre-wrap">{record.notes}</p> : null}
              </div>
            ) : null}
          </section>
        );
      })}

      {canDecide || decision ? (
        <section className="rounded-lg border border-staff-line p-5">
          <h2 className="font-serif text-2xl text-staff-strong">Final decision</h2>
          <p className="mt-2 mb-4 text-sm text-staff-muted">
            Record the hiring outcome after the rounds. The round outcomes stay on this record.
          </p>
          {decision ? (
            <div className="text-sm text-staff-body">
              <p className="text-staff-strong">{decisionLabel(decision.outcome)}</p>
              <p className="mt-2 whitespace-pre-wrap">{decision.rationale}</p>
              <p className="mt-3 text-xs text-staff-muted">By {decision.decidedBy.name}</p>
            </div>
          ) : (
            <form action={recordDecision} className="space-y-4">
              <input type="hidden" name="candidateId" value={candidate.id} />
              <label className="block space-y-1.5">
                <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Outcome</span>
                <select name="outcome" required defaultValue="" className={inputClass}>
                  <option value="" disabled>
                    Choose outcome
                  </option>
                  <option value="HIRE">Hire</option>
                  <option value="HOLD">Hold</option>
                  <option value="NO_HIRE">No Hire</option>
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                  Decision rationale
                </span>
                <textarea name="rationale" required rows={4} className={inputClass} />
              </label>
              <button className="rounded-md bg-staff-strong px-5 py-2.5 text-sm font-medium text-staff-bg">
                Record decision
              </button>
            </form>
          )}
        </section>
      ) : null}
    </div>
  );
}
