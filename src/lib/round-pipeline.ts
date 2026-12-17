import type { PrismaClient } from "@prisma/client";
import { findTrackForRoleLabel } from "@/lib/interview-setup";

export function currentRoundLabel(
  rounds: { id: string; name: string; sortOrder: number }[],
  records: { roundId: string; outcome: string }[],
  decided: boolean,
) {
  if (decided) return "Decision recorded";
  if (rounds.length === 0) return "—";
  const ordered = [...rounds].sort((a, b) => a.sortOrder - b.sortOrder);
  const current = ordered.find((round) => {
    const record = records.find((item) => item.roundId === round.id);
    return record?.outcome !== "PROCEED" && record?.outcome !== "ADVANCE";
  });
  if (!current) return "Ready for decision";
  const outcome = records.find((item) => item.roundId === current.id)?.outcome;
  if (outcome === "DO_NOT_ADVANCE" || outcome === "REJECT") return `${current.name} · Do not advance`;
  if (outcome === "FURTHER_EVIDENCE" || outcome === "HOLD") return `${current.name} · Further evidence`;
  if (outcome === "REASSESS") return `${current.name} · Reassess`;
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
