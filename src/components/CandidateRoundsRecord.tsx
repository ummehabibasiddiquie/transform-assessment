import Link from "next/link";
import { recordDecision } from "@/lib/actions";
import { assignCandidateRound, saveCandidateRound } from "@/lib/interview-actions";
import { currentRoundLabel } from "@/lib/round-pipeline";
import {
  PRACTICAL_FIELDS,
  PRACTICAL_SCORES,
  ROUND_OUTCOMES,
  readRoundData,
  roundOutcomeLabel,
  trackLabel,
} from "@/lib/hr-rounds";
import { processForTrack, stageForRound } from "@/lib/hiring-process";
import { RoundProcessFields } from "@/components/RoundProcessFields";
import { formatIndiaDateTime } from "@/lib/dates";
import { recommendationLabel } from "@/lib/scoring";
import { can } from "@/lib/permissions";
import type { StaffSession } from "@/lib/auth";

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
  dataJson: string;
  outcome: string;
  rating: number | null;
  interviewerId: string | null;
  interviewer: { name: string } | null;
};

export function CandidateRoundsRecord({
  candidate,
  track,
  rounds,
  records,
  decision,
  staff,
  staffUsers,
  saved,
  error,
}: {
  candidate: { id: string; name: string; email: string; status: string; createdAt: Date };
  track: { code: string; roleName: string; level: string };
  rounds: Round[];
  records: RecordRow[];
  decision: { outcome: string; rationale: string; decidedBy: { name: string } } | null;
  staff: StaffSession;
  staffUsers: { id: string; name: string }[];
  saved?: string;
  error?: string;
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
        {processForTrack(track.code) ? (
          <p className="mt-2 text-sm text-staff-muted">
            Advance moves to the next stage. Further evidence and Reassess stay on this stage. Do not
            advance stops the sequence.
          </p>
        ) : null}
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

      {rounds.map((round) => {
        const record = records.find((item) => item.roundId === round.id);
        const data = readRoundData(record?.dataJson ?? "{}");
        return (
          <section key={round.id} className="space-y-4 rounded-lg border border-staff-line p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                Round {round.sortOrder}
              </p>
              <h2 className="mt-1 font-serif text-2xl text-staff-strong">{round.name}</h2>
              {round.purpose ? (
                <p className="mt-2 text-sm leading-6 text-staff-body">{round.purpose}</p>
              ) : null}
              <p className="mt-2 text-sm text-staff-body">
                Interviewer: {record?.interviewer?.name ?? "Not assigned"}
              </p>
              {record?.outcome ? (
                <p className="mt-2 text-sm text-staff-strong">
                  Saved outcome: {roundOutcomeLabel(record.outcome)}
                  {record.rating != null ? ` · Rating ${record.rating}` : ""}
                </p>
              ) : (
                <p className="mt-2 text-sm text-staff-muted">Not recorded yet.</p>
              )}
            </div>
            {canDecide ? (
              <form action={assignCandidateRound} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="candidateId" value={candidate.id} />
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

            {round.questions.length > 0 ? (
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                  Use in this round
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-staff-body">
                  {round.questions.map((question) => (
                    <li key={question.id}>{question.prompt}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {canDecide || record?.interviewerId === staff.userId ? (
              <form action={saveCandidateRound} className="space-y-4">
                <input type="hidden" name="candidateId" value={candidate.id} />
                <input type="hidden" name="roundId" value={round.id} />

                <RoundProcessFields
                  trackCode={track.code}
                  level={track.level}
                  kind={round.kind}
                  data={data}
                />

                {round.kind === "PRACTICAL"
                  ? PRACTICAL_FIELDS.map((field) => (
                      <label key={field.name} className="block space-y-1.5">
                        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                          {field.label}
                        </span>
                        {"rows" in field && field.rows ? (
                          <textarea
                            name={`field-${field.name}`}
                            rows={field.rows}
                            defaultValue={data[field.name] ?? ""}
                            className={inputClass}
                          />
                        ) : (
                          <input
                            name={`field-${field.name}`}
                            defaultValue={data[field.name] ?? ""}
                            placeholder={"hint" in field ? field.hint : undefined}
                            className={inputClass}
                          />
                        )}
                      </label>
                    ))
                  : null}

                {round.kind === "PRACTICAL" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {PRACTICAL_SCORES.map((score) => (
                      <label key={score.name} className="block space-y-1.5">
                        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                          {score.label} (0–{score.max})
                        </span>
                        <input
                          name={`field-score-${score.name}`}
                          type="number"
                          min={0}
                          max={score.max}
                          step="0.5"
                          defaultValue={data[`score-${score.name}`] ?? ""}
                          className={inputClass}
                        />
                      </label>
                    ))}
                  </div>
                ) : null}

                {round.kind === "INTERVIEW" ? (
                  <>
                    <label className="block space-y-1.5">
                      <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                        Evidence interview notes
                      </span>
                      <textarea
                        name="field-evidence"
                        rows={4}
                        defaultValue={data.evidence ?? ""}
                        className={inputClass}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                        Live screening notes
                      </span>
                      <textarea
                        name="field-screening"
                        rows={4}
                        defaultValue={data.screening ?? ""}
                        className={inputClass}
                      />
                    </label>
                  </>
                ) : null}

                <label className="block space-y-1.5">
                  <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
                    Round notes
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
                      {(stageForRound(track.code, round.kind)?.outcomes ?? ROUND_OUTCOMES).map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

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
              <p className="text-staff-strong">{recommendationLabel(decision.outcome)}</p>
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
                  <option value="STRONG_HIRE">Strong Hire</option>
                  <option value="HIRE">Hire</option>
                  <option value="HOLD">Hold / Further Check</option>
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
