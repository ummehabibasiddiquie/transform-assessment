import { NextResponse } from "next/server";
import { getStaffSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { assessmentTemplateBuffer, roleQuestionsBuffer } from "@/lib/question-sheet";

export async function GET(request: Request) {
  const staff = await getStaffSession();
  if (!staff || !can(staff.role, "editAssessment")) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const role = params.get("role");
  const exported = role ? await roleQuestionsBuffer(prisma, role) : null;
  if (role && !exported) {
    return NextResponse.json({ error: "Role not found." }, { status: 404 });
  }
  const body = exported ?? assessmentTemplateBuffer();
  const filename =
    role === "ALL" ? "question-library.xlsx" : role ? `${role}-questions.xlsx` : "assessment-template.xlsx";
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
