import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  briefingDisplayName,
  candidateOpenFiles,
  isSafeBriefingPath,
} from "@/lib/briefing-files";
import { isInviteExpired } from "@/lib/invite-expiry";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const requested = (url.searchParams.get("file") ?? "").trim();
  if (!token) {
    return NextResponse.json({ error: "Missing invite." }, { status: 400 });
  }
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { assessmentVersion: { include: { assessment: true } } },
  });
  if (invite && isInviteExpired(invite.completeBy)) {
    return NextResponse.json(
      { error: "This assessment link has expired. The last date and time to complete it has passed." },
      { status: 403 },
    );
  }
  const files = candidateOpenFiles(invite?.assessmentVersion.assessment ?? {});
  const match =
    files.find((item) => item === requested || briefingDisplayName(item) === requested) ??
    (requested ? undefined : files[0]);
  if (!invite || !match || !isSafeBriefingPath(match)) {
    return NextResponse.json({ error: "No briefing file on this assessment." }, { status: 404 });
  }
  const parts = match.split("/").filter(Boolean);
  try {
    const data = await readFile(path.join(process.cwd(), "uploads", "briefings", ...parts));
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${briefingDisplayName(match)}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
}
