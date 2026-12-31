import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStaffSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import {
  attachmentDisposition,
  loadCandidateUploadBytes,
  parseStoredUploads,
} from "@/lib/candidate-uploads";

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
  const [attemptId, taskId] = parts;
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    select: { id: true },
  });
  if (!attempt) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const response = await prisma.response.findUnique({
    where: { attemptId_taskId: { attemptId, taskId } },
    select: { contentJson: true },
  });
  const recorded = parseStoredUploads(response?.contentJson).find((file) => file.stored === stored);
  const downloadName = (recorded?.name || parts[2].replace(/^\d+-/, "")).replace(/"/g, "");
  const data = await loadCandidateUploadBytes(
    recorded ?? {
      name: downloadName,
      size: 0,
      stored,
    },
  );
  if (!data) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": attachmentDisposition(downloadName),
    },
  });
}
