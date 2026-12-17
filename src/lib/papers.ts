import type { PrismaClient } from "@prisma/client";
import {
  ensureRoleVersionForTrack,
  publishTrackAssessmentPaper,
  trackAssessmentPaperName,
  trackRoleLabel,
} from "@/lib/assemble";
import { TEST_DURATION_MIN } from "@/lib/invite-email";

export const CUSTOM_PAPER_ROLE = "Custom paper";

export function isStaffPaper(name: string, roleName: string) {
  if (roleName === CUSTOM_PAPER_ROLE) return true;
  const title = name.trim();
  const role = roleName.trim();
  if (/work simulation/i.test(title)) return false;
  return title.length > 0 && title !== role;
}

export function designerUrl(trackCode?: string, paperId?: string, extra?: string, versionId?: string) {
  if (!trackCode) return "/console/library";
  const params = new URLSearchParams();
  if (paperId) params.set("assessment", paperId);
  if (versionId) params.set("version", versionId);
  if (extra) params.set("saved", extra);
  const query = params.toString();
  const path = `/console/library/questions/role/${encodeURIComponent(trackCode)}`;
  return query ? `${path}?${query}` : path;
}

export async function publishedPapersForDesigner(
  prisma: PrismaClient,
  tracks: { code: string; roleName: string; level: string }[],
) {
  const versions = await prisma.assessmentVersion.findMany({
    where: {
      status: "PUBLISHED",
      invites: { none: {} },
      assessment: { status: { not: "ARCHIVED" } },
    },
    include: {
      assessment: { include: { roleVersion: { include: { role: true } } } },
      tasks: { select: { id: true } },
    },
    orderBy: [{ publishedAt: "desc" }, { version: "desc" }],
  });
  return versions
    .filter((item) => item.tasks.length > 0)
    .filter((item) => isStaffPaper(item.assessment.name, item.assessment.roleVersion.role.name))
    .map((item) => {
      const roleName = item.assessment.roleVersion.role.name;
      const track = tracks.find((row) => trackRoleLabel(row) === roleName);
      const previous = item.status === "ARCHIVED" ? " (previous)" : "";
      const roleBit = roleName === CUSTOM_PAPER_ROLE ? "custom" : roleName;
      return {
        go: `paper:${item.assessmentId}:${item.id}`,
        paperId: item.assessmentId,
        versionId: item.id,
        trackCode: track?.code,
        label: `${item.assessment.name} · ${roleBit} · v${item.version}${previous}`,
      };
    });
}

export async function ensureCustomRoleVersion(prisma: PrismaClient) {
  let roleRecord = await prisma.role.findFirst({ where: { name: CUSTOM_PAPER_ROLE } });
  if (!roleRecord) {
    roleRecord = await prisma.role.create({
      data: {
        name: CUSTOM_PAPER_ROLE,
        purpose: "Papers written from scratch, not tied to a hiring role.",
        status: "ACTIVE",
      },
    });
  }
  let roleVersion = await prisma.roleVersion.findFirst({
    where: { roleId: roleRecord.id, status: "PUBLISHED" },
    orderBy: { version: "desc" },
  });
  if (!roleVersion) {
    roleVersion = await prisma.roleVersion.create({
      data: {
        roleId: roleRecord.id,
        version: 1,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
  }
  return roleVersion;
}

export async function customPapers(prisma: PrismaClient) {
  const roleVersion = await prisma.roleVersion.findFirst({
    where: { role: { name: CUSTOM_PAPER_ROLE }, status: "PUBLISHED" },
    orderBy: { version: "desc" },
    include: {
      assessments: {
        include: {
          versions: { include: { tasks: true }, orderBy: { version: "desc" } },
        },
      },
    },
  });
  return roleVersion?.assessments ?? [];
}

export async function createBlankPaper(prisma: PrismaClient, title: string) {
  const name = title.trim();
  if (!name) throw new Error("Give the paper a title.");
  const roleVersion = await ensureCustomRoleVersion(prisma);
  const assessment = await prisma.assessment.create({
    data: {
      roleVersionId: roleVersion.id,
      name,
      durationMin: TEST_DURATION_MIN,
      status: "PUBLISHED",
    },
  });
  await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: 1,
      status: "DRAFT",
      instructions: `Answer the questions for ${name}. Save as you go. Answer keys are not shown.`,
      aiPolicy: "Follow the permission shown on each task.",
    },
  });
  return assessment;
}

export async function papersForTrack(prisma: PrismaClient, trackCode: string) {
  const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!track) return [];
  const roleVersion = await prisma.roleVersion.findFirst({
    where: { role: { name: trackRoleLabel(track) }, status: "PUBLISHED" },
    orderBy: { version: "desc" },
    include: {
      assessments: {
        include: {
          versions: {
            include: { tasks: true, invites: { select: { id: true }, take: 1 } },
            orderBy: { version: "desc" },
          },
        },
        orderBy: { name: "asc" },
      },
    },
  });
  return (roleVersion?.assessments ?? []).filter(
    (paper) =>
      paper.status !== "ARCHIVED" &&
      isStaffPaper(paper.name, trackRoleLabel(track)) &&
      paper.versions.every((version) => version.invites.length === 0),
  );
}

export async function createNamedPaper(prisma: PrismaClient, trackCode: string, title: string) {
  const track = await prisma.assessmentTrack.findUnique({ where: { code: trackCode } });
  if (!track || track.status !== "ACTIVE") {
    throw new Error("Choose an active role and level.");
  }
  const name = title.trim() || trackRoleLabel(track);
  const roleVersion = await ensureRoleVersionForTrack(prisma, track);
  const assessment = await prisma.assessment.create({
    data: {
      roleVersionId: roleVersion.id,
      name,
      durationMin: track.durationMin || TEST_DURATION_MIN,
      status: "PUBLISHED",
    },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      version: 1,
      status: "DRAFT",
      instructions:
        track.parentProfile.trim() ||
        `Complete the assessment for ${name}. Save as you go. Answer keys are not shown.`,
      aiPolicy: track.aiPolicy || "Follow the permission shown on each task.",
      criticalGates: track.criticalGates,
    },
  });
  return { assessment, version };
}

export async function ensureAssessmentInvitePapers(prisma: PrismaClient) {
  await prisma.assessmentTrack.updateMany({
    where: { status: "ACTIVE", paperKind: { notIn: ["ASSESSMENT", "ROUNDS"] } },
    data: { paperKind: "ASSESSMENT" },
  });
  const tracks = await prisma.assessmentTrack.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, code: true, roleName: true, level: true },
  });
  for (const track of tracks) {
    const roleLabel = trackRoleLabel(track);
    const name = trackAssessmentPaperName(track);
    const published = await prisma.assessmentVersion.findFirst({
      where: {
        status: "PUBLISHED",
        tasks: { some: {} },
        invites: { none: {} },
        assessment: {
          status: { not: "ARCHIVED" },
          roleVersion: { role: { name: roleLabel } },
        },
      },
      select: { id: true },
    });
    if (!published) {
      await publishTrackAssessmentPaper(prisma, track.code);
    }
  }
}

export async function publishedPapersForInvite(prisma: PrismaClient) {
  const versions = await prisma.assessmentVersion.findMany({
    where: {
      status: "PUBLISHED",
      invites: { none: {} },
      assessment: { status: { not: "ARCHIVED" } },
    },
    include: {
      assessment: { include: { roleVersion: { include: { role: true } } } },
      tasks: { select: { id: true } },
    },
    orderBy: [{ publishedAt: "desc" }, { version: "desc" }],
  });
  const latest = new Map<string, (typeof versions)[number]>();
  for (const version of versions) {
    if (version.tasks.length === 0) continue;
    if (!isStaffPaper(version.assessment.name, version.assessment.roleVersion.role.name)) continue;
    const current = latest.get(version.assessmentId);
    if (!current || version.version > current.version) {
      latest.set(version.assessmentId, version);
    }
  }
  return [...latest.values()].map((version) => {
    const roleName = version.assessment.roleVersion.role.name;
    const roleBit = roleName === CUSTOM_PAPER_ROLE ? "custom" : roleName;
    return {
      value: version.id,
      label: `${version.assessment.name} · ${version.tasks.length} tasks`,
      roleName,
      durationMin: version.assessment.durationMin,
      taskCount: version.tasks.length,
    };
  });
}

export type InviteRoleOption = {
  code: string;
  label: string;
  defaultMin: number;
  kind: "assessment" | "rounds";
  assessments: { id: string; label: string; durationMin: number }[];
};

export function inviteRolesFromLibrary(
  tracks: { code: string; roleName: string; level: string; durationMin: number; paperKind?: string }[],
  papers: { value: string; label: string; roleName: string; durationMin: number; taskCount?: number }[],
): InviteRoleOption[] {
  const roles: InviteRoleOption[] = tracks.map((track) => {
    const roleLabel = trackRoleLabel(track);
    const assessments = papers
      .filter((paper) => paper.roleName === roleLabel)
      .sort((a, b) => (b.taskCount ?? 0) - (a.taskCount ?? 0))
      .map((paper) => ({
        id: paper.value,
        label: paper.label,
        durationMin: paper.durationMin,
      }));
    return {
      code: track.code,
      label: `${track.roleName} — ${track.level}`,
      defaultMin: track.durationMin || TEST_DURATION_MIN,
      kind: track.paperKind === "ROUNDS" ? ("rounds" as const) : ("assessment" as const),
      assessments: track.paperKind === "ROUNDS" ? [] : assessments,
    };
  });
  const covered = new Set(tracks.map((track) => trackRoleLabel(track)));
  const leftover = new Map<string, InviteRoleOption>();
  for (const paper of papers) {
    if (covered.has(paper.roleName)) continue;
    const current = leftover.get(paper.roleName);
    const assessment = { id: paper.value, label: paper.label, durationMin: paper.durationMin };
    if (current) {
      current.assessments.push(assessment);
      continue;
    }
    leftover.set(paper.roleName, {
      code: `paper-role:${paper.roleName}`,
      label: paper.roleName,
      defaultMin: paper.durationMin || TEST_DURATION_MIN,
      kind: "assessment",
      assessments: [assessment],
    });
  }
  return [...roles, ...leftover.values()];
}
