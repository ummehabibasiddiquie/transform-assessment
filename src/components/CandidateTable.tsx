import Link from "next/link";
import { formatIndiaDateTime } from "@/lib/dates";
import { candidateStatusLabel, recommendationLabel } from "@/lib/scoring";

export type CandidateRow = {
  id: string;
  name: string;
  email: string;
  status: string;
  createdAt: Date;
  attempts: { testScore: number | null; status: string; recommendation: string | null }[];
  decisions: { outcome: string }[];
  invites: {
    createdAt: Date;
    emailSentAt: Date | null;
    assessmentVersion: {
      assessment: { name: string; roleVersion?: { role: { name: string } } };
    };
  }[];
  roleLabel?: string;
  currentRound?: string;
};

function invitedOn(candidate: CandidateRow) {
  const invite = candidate.invites[0];
  return invite?.emailSentAt ?? invite?.createdAt ?? candidate.createdAt;
}

export function CandidateTable({ candidates }: { candidates: CandidateRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-staff-line">
      <table className="w-full min-w-[920px] text-left text-sm">
        <thead className="border-b border-staff-line text-xs uppercase tracking-[0.14em] text-staff-muted">
          <tr>
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">Role applied for</th>
            <th className="px-4 py-3 font-medium">Invited</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Current round</th>
            <th className="px-4 py-3 font-medium">Assessment score</th>
            <th className="px-4 py-3 font-medium">System view</th>
            <th className="px-4 py-3 font-medium">Decision</th>
            <th className="px-4 py-3 font-medium">Opened</th>
          </tr>
        </thead>
        <tbody>
          {candidates.length === 0 ? (
            <tr>
              <td className="px-4 py-8 text-staff-muted" colSpan={9}>
                No candidates match this view.
              </td>
            </tr>
          ) : (
            candidates.map((candidate) => {
              const attempt = candidate.attempts[0];
              const decision = candidate.decisions[0];
              return (
                <tr key={candidate.id} className="border-b border-staff-line last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      className="text-staff-strong hover:underline"
                      href={`/console/candidates/${candidate.id}`}
                      prefetch={false}
                    >
                      {candidate.name}
                    </Link>
                    <p className="text-xs text-staff-muted">{candidate.email}</p>
                  </td>
                  <td className="px-4 py-3 text-staff-body">
                    {candidate.roleLabel ||
                      candidate.invites[0]?.assessmentVersion.assessment.roleVersion?.role.name ||
                      "—"}
                  </td>
                  <td className="px-4 py-3 text-staff-body">
                    {formatIndiaDateTime(invitedOn(candidate))}
                  </td>
                  <td className="px-4 py-3 text-staff-body">
                    {candidateStatusLabel(candidate.status)}
                  </td>
                  <td className="px-4 py-3 text-staff-body">{candidate.currentRound || "—"}</td>
                  <td className="px-4 py-3">
                    {attempt?.testScore != null
                      ? `${attempt.testScore}%`
                      : attempt?.status === "SUBMITTED"
                        ? "To mark"
                        : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {attempt?.recommendation
                      ? recommendationLabel(attempt.recommendation)
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {decision
                      ? decision.outcome === "STRONG_HIRE"
                        ? "Hire"
                        : decision.outcome === "HOLD"
                          ? "Hold"
                          : recommendationLabel(decision.outcome)
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      className="text-staff-accent hover:underline"
                      href={`/console/candidates/${candidate.id}`}
                      prefetch={false}
                    >
                      Open record
                    </Link>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
