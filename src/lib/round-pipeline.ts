import type { PrismaClient } from "@prisma/client";
import { findTrackForRoleLabel } from "@/lib/interview-setup";

export function roundsForCandidate<T extends { kind: string }>(
  rounds: T[],
  candidateHasAssessment: boolean,
) {
  if (candidateHasAssessment) return rounds;
  return rounds.filter(
    (round) => round.kind !== "ASSESSMENT" && round.kind !== "ASSESSMENT_REVIEW",
  );
}

export function currentRoundLabel(
  rounds: { id: string; name: string; sortOrder: number; kind?: string }[],
  records: { roundId: string; outcome: string }[],
  decided: boolean,
  assessmentSubmitted = false,
) {
  if (decided) return "Decision recorded";
  if (rounds.length === 0) return "—";
  const ordered = [...rounds].sort((a, b) => a.sortOrder - b.sortOrder);
  const rejected = ordered.find((round) => {
    const outcome = records.find((item) => item.roundId === round.id)?.outcome;
    return outcome === "DO_NOT_ADVANCE" || outcome === "REJECT";
  });
  if (rejected) return `${rejected.name} · Reject`;
  const current = ordered.find((round) => {
    const record = records.find((item) => item.roundId === round.id);
    if (
      assessmentSubmitted &&
      round.kind === "ASSESSMENT" &&
      record?.outcome !== "HOLD" &&
      record?.outcome !== "FURTHER_EVIDENCE" &&
      record?.outcome !== "REASSESS" &&
      record?.outcome !== "RESCHEDULE"
    ) {
      return false;
    }
    return record?.outcome !== "PROCEED" && record?.outcome !== "ADVANCE";
  });
  if (!current) return "Ready for decision";
  const outcome = records.find((item) => item.roundId === current.id)?.outcome;
  if (outcome === "FURTHER_EVIDENCE" || outcome === "HOLD" || outcome === "REASSESS" || outcome === "RESCHEDULE") {
    return `${current.name} · Hold`;
  }
  return current.name;
}

export async function trackForCandidate(
  prisma: PrismaClient,
  candidate: {
    trackCode: string;
    invites: { assessmentVersion: { assessment: { roleVersion: { role: { name: string } } } } }[];
  },
) {
  if (candidate.trackCode) {
    return prisma.assessmentTrack.findUnique({ where: { code: candidate.trackCode } });
  }
  const roleName = candidate.invites[0]?.assessmentVersion.assessment.roleVersion.role.name ?? "";
  if (!roleName) return null;
  return findTrackForRoleLabel(prisma, roleName);
}
