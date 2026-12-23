import { ROUND_OUTCOMES } from "@/lib/hr-rounds";
const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent";

export type FeedbackCriterion = {
  id: string;
  label: string;
  maxScore: number | null;
  guidance: string;
  score: number | null;
};

function selectedRecommendation(outcome: string) {
  if (outcome === "PROCEED" || outcome === "ADVANCE") return "PROCEED";
  if (["HOLD", "FURTHER_EVIDENCE", "REASSESS", "RESCHEDULE"].includes(outcome)) return "HOLD";
  if (outcome === "REJECT" || outcome === "DO_NOT_ADVANCE") return "REJECT";
  return "";
}

export function RoundFeedbackFields({
  interviewerName,
  rating,
  notes,
  outcome,
  criteria,
  guidance,
  durationMin,
}: {
  interviewerName: string;
  rating: number | null;
  notes: string;
  outcome: string;
  criteria: FeedbackCriterion[];
  guidance: string;
  durationMin: number | null;
}) {
  return (
    <div className="space-y-4">
      {durationMin || guidance ? (
        <div className="space-y-1 text-sm text-staff-body">
          {durationMin ? <p>Duration: {durationMin} minutes</p> : null}
          {guidance ? <p className="whitespace-pre-wrap text-staff-muted">{guidance}</p> : null}
        </div>
      ) : null}
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Interviewer name</span>
        <input
          name="interviewerName"
          defaultValue={interviewerName}
          placeholder="Enter the interviewer's name"
          className={inputClass}
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Overall rating 1–5</span>
        <select name="rating" defaultValue={rating ?? ""} className={inputClass}>
          <option value="">Not rated</option>
          {[1, 2, 3, 4, 5].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {criteria.length > 0 ? (
        <div className="space-y-3">
          <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Criteria scores (optional, guidance only)
          </p>
          {criteria.map((criterion) => (
            <label key={criterion.id} className="block space-y-1.5">
              <span className="text-sm text-staff-strong">
                {criterion.label}
                {criterion.maxScore != null ? ` (out of ${criterion.maxScore})` : ""}
              </span>
              {criterion.guidance ? (
                <span className="block text-xs text-staff-muted">{criterion.guidance}</span>
              ) : null}
              <input
                name={`criterion-${criterion.id}`}
                type="number"
                min={0}
                max={criterion.maxScore ?? undefined}
                step="any"
                defaultValue={criterion.score ?? ""}
                placeholder="Optional"
                className={inputClass}
              />
            </label>
          ))}
        </div>
      ) : null}
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Comments</span>
        <textarea name="notes" rows={4} defaultValue={notes} className={inputClass} />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">Recommendation</span>
        <select name="outcome" defaultValue={selectedRecommendation(outcome)} className={inputClass}>
          <option value="">Not decided</option>
          {ROUND_OUTCOMES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function SuggestedRoundQuestions({
  questions,
}: {
  questions: { id: string; prompt: string; reason: string }[];
}) {
  if (questions.length === 0) return null;
  return (
    <div className="mt-3">
      <p className="text-xs uppercase tracking-[0.16em] text-staff-muted">
        Suggested from this candidate’s results
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-staff-body">
        {questions.map((question) => (
          <li key={question.id}>
            {question.prompt}
            <span className="block text-xs text-staff-muted">{question.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
