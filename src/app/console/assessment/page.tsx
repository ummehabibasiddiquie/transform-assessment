import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/access";
import { trackRoleLabel } from "@/lib/assemble";

export default async function AssessmentContentPage({
  searchParams,
}: {
  searchParams: Promise<{
    role?: string;
    paper?: string;
    go?: string;
    saved?: string;
  }>;
}) {
  await requireStaff("editAssessment");
  const query = await searchParams;
  let roleCode = query.role?.trim() ?? "";
  let paperId = query.paper?.trim() ?? "";
  if (query.go?.startsWith("role:")) {
    roleCode = query.go.slice(5);
    paperId = "";
  } else if (query.go?.startsWith("paper:")) {
    paperId = query.go.split(":")[1] ?? "";
  }

  if (paperId) {
    const paper = await prisma.assessment.findUnique({
      where: { id: paperId },
      include: { roleVersion: { include: { role: true } } },
    });
    if (paper) {
      const tracks = await prisma.assessmentTrack.findMany({
        where: { status: "ACTIVE" },
        select: { code: true, roleName: true, level: true },
      });
      const track = tracks.find((item) => trackRoleLabel(item) === paper.roleVersion.role.name);
      if (track) {
        const params = new URLSearchParams({ assessment: paper.id });
        if (query.saved) params.set("saved", query.saved);
        redirect(`/console/library/questions/role/${encodeURIComponent(track.code)}?${params.toString()}`);
      }
    }
  }

  if (roleCode) {
    redirect(`/console/library/questions/role/${encodeURIComponent(roleCode)}`);
  }
  redirect("/console/library");
}
