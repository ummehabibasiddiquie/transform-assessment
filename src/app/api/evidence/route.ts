import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStaffSession } from "@/lib/auth";
import { can } from "@/lib/permissions";

export async function GET(request: Request) {
  const staff = await getStaffSession();
  if (!staff || !can(staff.role, "viewCandidates")) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  const stored = new URL(request.url).searchParams.get("file") ?? "";
  const parts = stored.split("/").filter(Boolean);
  if (parts.length !== 3 || parts.some((part) => part.includes(".."))) {
    return NextResponse.json({ error: "Invalid file." }, { status: 400 });
  }
  const [attemptId] = parts;
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    select: { id: true },
  });
  if (!attempt) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const disk = path.join(process.cwd(), "uploads", "candidate", ...parts);
  try {
    const data = await readFile(disk);
    const downloadName = parts[2].replace(/^\d+-/, "").replace(/"/g, "");
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${downloadName}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
}
