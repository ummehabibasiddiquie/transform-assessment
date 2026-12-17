import {
  stageForRound,
  suggestedOutcome,
  type ProcessStage,
} from "@/lib/hiring-process";

const inputClass =
  "w-full rounded-md border border-staff-line bg-staff-bg px-3 py-2 text-sm text-staff-strong outline-none focus:border-staff-accent";

function scoreOptions(field: { max: number; step?: number }) {
  const step = field.step ?? 1;
  const values: number[] = [];
  for (let value = 0; value <= field.max + 0.001; value += step) {
    values.push(Number(value.toFixed(1)));
  }
  return values;
}

export function RoundProcessFields({
  trackCode,
  level,
  kind,
  data,
}: {
  trackCode: string;
  level: string;
  kind: string;
  data: Record<string, string>;
}) {
  const stage = stageForRound(trackCode, kind);
  if (!stage) return null;
  const suggestion = suggestedOutcome(trackCode, kind, level, data);
  return (
    <div className="space-y-4">
      <p className="text-sm text-staff-body">{stage.timing}</p>
      <p className="text-sm text-staff-muted">{stage.owner}</p>
      {stage.scores?.map((field) => (
        <label key={field.name} className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">{field.label}</span>
          <select name={`field-${field.name}`} defaultValue={data[field.name] ?? ""} className={inputClass}>
            <option value="">Not scored</option>
            {scoreOptions(field).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      ))}
      {stage.gates?.map((gate) => (
        <label key={gate.name} className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">{gate.label}</span>
          <select name={`field-${gate.name}`} defaultValue={data[gate.name] ?? ""} className={inputClass}>
            <option value="">Not recorded</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
          </select>
        </label>
      ))}
      {kind === "SA_PRACTICAL" ? (
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">
            Environment issue that stopped the session
          </span>
          <select name="field-environment" defaultValue={data.environment ?? ""} className={inputClass}>
            <option value="">Not recorded</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
          </select>
        </label>
      ) : null}
      {stage.notes?.map((note) => (
        <label key={note.name} className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.16em] text-staff-muted">{note.label}</span>
          {note.rows ? (
            <textarea
              name={`field-${note.name}`}
              rows={note.rows}
              defaultValue={data[note.name] ?? ""}
              className={inputClass}
            />
          ) : (
            <input name={`field-${note.name}`} defaultValue={data[note.name] ?? ""} className={inputClass} />
          )}
        </label>
      ))}
      {suggestion ? (
        <p className="text-sm text-staff-strong">
          Package rule from the saved scores: {suggestion.outcome.replaceAll("_", " ").toLowerCase()} ·{" "}
          {suggestion.total == null
            ? ""
            : `${Number.isInteger(suggestion.total) ? suggestion.total : suggestion.total.toFixed(1)} / 100. `}
          {suggestion.detail}
        </p>
      ) : stage.scores ? (
        <p className="text-sm text-staff-muted">
          Save the scores and evidence checks to see the package decision rule. A high total does not
          replace a missing minimum, missing evidence, or an unresolved critical issue.
        </p>
      ) : null}
    </div>
  );
}

export function stageOutcomes(stage: ProcessStage | null) {
  return stage?.outcomes ?? null;
}
