import { assignCandidateRound, saveCandidateRound } from "@/lib/interview-actions";
import { ROUND_OUTCOMES, readRoundData, roundOutcomeLabel } from "@/lib/hr-rounds";
import { currentRoundLabel } from "@/lib/round-pipeline";
import { stageForRound } from "@/lib/hiring-process";
import { RoundProcessFields } from "@/components/RoundProcessFields";

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent";

type Round = {
  id: string;
  sortOrder: number;
  name: string;
  purpose: string;
  kind: string;
  questions: { id: string; prompt: string }[];
};

type RecordRow = {
  roundId: string;
  notes: string;
  outcome: string;
  rating: number | null;
  dataJson?: string;
  interviewerId: string | null;
  interviewer: { name: string } | null;
};

export function CandidateRoundPipeline({
  candidateId,
  trackCode,
  level,
  rounds,
  records,
  staffUsers,
  staffId,
  canAssign,
  decided,
}: {
  candidateId: string;
  trackCode: string;
  level: string;
  rounds: Round[];
  records: RecordRow[];
  staffUsers: { id: string; name: string; role: string }[];
  staffId: string;
  canAssign: boolean;
  decided: boolean;
}) {
  const current = currentRoundLabel(rounds, records, decided);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-serif text-2xl text-staff-strong">Interview rounds</h2>
        <p className="mt-2 text-sm text-staff-body">Current round: {current}</p>
        <p className="mt-1 text-sm text-staff-muted">
          Assign an interviewer, then record the stage evidence and outcome. Advance moves this
          candidate to the next stage. The final hiring decision stays with admin.
        </p>
      </div>
      {rounds.map((round) => {
        const record = records.find((item) => item.roundId === round.id);
        const canSave = canAssign || record?.interviewerId === staffId;
        return (
          <article key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                Round {round.sortOrder}
              </p>
              <h3 className="mt-1 font-serif text-xl text-staff-strong">{round.name}</h3>
              {round.purpose ? (
                <p className="mt-2 text-sm leading-6 text-staff-body">{round.purpose}</p>
              ) : null}
              <p className="mt-2 text-sm text-staff-body">
                Interviewer: {record?.interviewer?.name ?? "Not assigned"}
              </p>
              {record?.outcome ? (
                <p className="mt-1 text-sm text-staff-strong">
                  Saved outcome: {roundOutcomeLabel(record.outcome)}
                  {record.rating != null ? ` · Rating ${record.rating}` : ""}
                </p>
              ) : (
                <p className="mt-1 text-sm text-staff-muted">Not recorded yet.</p>
              )}
            </div>
            {round.questions.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-sm text-staff-body">
                {round.questions.map((question) => (
                  <li key={question.id}>{question.prompt}</li>
                ))}
              </ul>
            ) : null}
            {canAssign ? (
              <form action={assignCandidateRound} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="candidateId" value={candidateId} />
                <input type="hidden" name="roundId" value={round.id} />
                <label className="block min-w-56 flex-1 space-y-1.5">
                  <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                    Assign interviewer
                  </span>
                  <select
                    name="interviewerId"
                    required
                    defaultValue={record?.interviewerId ?? ""}
                    className={inputClass}
                  >
                    <option value="" disabled>
                      Choose interviewer
                    </option>
                    {staffUsers.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="rounded-md border border-staff-line px-4 py-2 text-sm text-staff-strong">
                  Save assignment
                </button>
              </form>
            ) : null}
            {canSave ? (
              <form action={saveCandidateRound} className="space-y-3">
                <input type="hidden" name="candidateId" value={candidateId} />
                <input type="hidden" name="roundId" value={round.id} />
                <RoundProcessFields
                  trackCode={trackCode}
                  level={level}
                  kind={round.kind}
                  data={readRoundData(record?.dataJson ?? "{}")}
                />
                <label className="block space-y-1.5">
                  <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                    Round feedback
                  </span>
                  <textarea
                    name="notes"
                    rows={4}
                    defaultValue={record?.notes ?? ""}
                    className={inputClass}
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Rating</span>
                    <select name="rating" defaultValue={record?.rating ?? ""} className={inputClass}>
                      <option value="">Not rated</option>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Outcome</span>
                    <select name="outcome" defaultValue={record?.outcome ?? ""} className={inputClass}>
                      <option value="">Not decided</option>
                      {(stageForRound(trackCode, round.kind)?.outcomes ?? ROUND_OUTCOMES).map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button className="rounded-md bg-staff-accent px-4 py-2.5 text-sm font-medium text-staff-bg">
                  Save round
                </button>
              </form>
            ) : (
              <p className="text-sm text-staff-muted">
                {record?.notes ? record.notes : "Feedback is saved by the assigned interviewer."}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
