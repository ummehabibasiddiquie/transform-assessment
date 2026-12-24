// Parked. The live path is Microsoft Excel and Word in src/lib/onedrive.ts.
import { createSign } from "crypto";
import { prisma } from "@/lib/db";
import { candidateDriveFileName } from "@/lib/candidate-file-name";

type DriveFile = {
  id: string;
  webViewLink?: string;
  mimeType?: string;
};

function credentials() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() ?? "";
  if (!email || !key) return null;
  return { email, key, folderId };
}

export function googleDriveConfigured() {
  const config = credentials();
  return Boolean(config?.folderId);
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function accessToken() {
  const config = credentials();
  if (!config) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(
    JSON.stringify({
      iss: config.email,
      scope: "https://www.googleapis.com/auth/drive",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(config.key).toString("base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claim}.${signature}`,
    }),
  });
  if (!response.ok) {
    console.error("Google Drive sign-in failed.", await response.text());
    return null;
  }
  const body = (await response.json()) as { access_token?: string };
  return body.access_token ?? null;
}

export function driveFileId(url: string) {
  const match =
    url.match(/\/d\/([a-zA-Z0-9_-]+)/) ??
    url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return match?.[1] ?? "";
}

async function driveRequest(token: string, path: string, init: RequestInit = {}) {
  const separator = path.includes("?") ? "&" : "?";
  return fetch(`https://www.googleapis.com/drive/v3/${path}${separator}supportsAllDrives=true`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

function fileLink(file: DriveFile) {
  if (file.webViewLink) return file.webViewLink;
  if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
    return `https://docs.google.com/spreadsheets/d/${file.id}/edit`;
  }
  if (file.mimeType === "application/vnd.google-apps.document") {
    return `https://docs.google.com/document/d/${file.id}/edit`;
  }
  return `https://drive.google.com/file/d/${file.id}/view`;
}

const BLANK_SHEET = "blank-sheet";
const BLANK_DOC = "blank-doc";

export function assessmentNeedsBlankFiles(assessment: {
  needsBlankSheet?: boolean | null;
  needsBlankDoc?: boolean | null;
}) {
  return Boolean(assessment.needsBlankSheet || assessment.needsBlankDoc);
}

async function createBlankDriveFile(
  token: string,
  kind: "sheet" | "doc",
  fileName: string,
  folderId: string,
) {
  const created = await driveRequest(token, "files?fields=id,webViewLink,mimeType", {
    method: "POST",
    body: JSON.stringify({
      name: fileName,
      mimeType:
        kind === "sheet"
          ? "application/vnd.google-apps.spreadsheet"
          : "application/vnd.google-apps.document",
      parents: [folderId],
    }),
  });
  if (!created.ok) {
    const detail = await created.text();
    console.error("Google Drive could not create the blank file.", detail);
    if (detail.includes("storageQuotaExceeded") || detail.includes("do not have storage quota")) {
      throw new Error(
        "Google Drive could not create the blank file. This Google account has no storage for the service account. Use a shared drive, or a Google Workspace account.",
      );
    }
    throw new Error("Google Drive could not create the blank file for this candidate.");
  }
  const file = (await created.json()) as DriveFile;
  const permission = await driveRequest(token, `files/${file.id}/permissions`, {
    method: "POST",
    body: JSON.stringify({ type: "anyone", role: "writer", allowFileDiscovery: false }),
  });
  if (!permission.ok) {
    throw new Error("Google Drive created the file, but could not give the candidate edit access.");
  }
  return file;
}

export async function prepareCandidateBlankFiles(input: {
  candidateId: string;
  assessmentId: string;
  candidateName: string;
  roleName: string;
  attemptId?: string;
}) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: input.assessmentId },
    select: { id: true, needsBlankSheet: true, needsBlankDoc: true },
  });
  if (!assessment || !assessmentNeedsBlankFiles(assessment)) return;

  const wanted = [
    assessment.needsBlankSheet ? BLANK_SHEET : "",
    assessment.needsBlankDoc ? BLANK_DOC : "",
  ].filter(Boolean);
  const existing = await prisma.candidateFile.findMany({
    where: { candidateId: input.candidateId, templateUrl: { in: wanted } },
  });
  if (input.attemptId) {
    await prisma.candidateFile.updateMany({
      where: { candidateId: input.candidateId, attemptId: null },
      data: { attemptId: input.attemptId },
    });
  }
  const missing = wanted.filter(
    (kind) => !existing.some((file) => file.templateUrl === kind && file.driveFileId),
  );
  if (missing.length === 0) return;

  const config = credentials();
  const token = await accessToken();
  if (!config?.folderId || !token) {
    throw new Error("Google Drive is not set up, so a blank Sheet or Doc cannot be created for this candidate.");
  }

  for (const kind of missing) {
    const fileName = candidateDriveFileName({
      candidateName: input.candidateName,
      roleName: input.roleName,
      label: kind === BLANK_SHEET ? "Sheet" : "Doc",
    });
    const file = await createBlankDriveFile(token, kind === BLANK_SHEET ? "sheet" : "doc", fileName, config.folderId);
    await prisma.candidateFile.create({
      data: {
        candidateId: input.candidateId,
        attemptId: input.attemptId ?? null,
        assessmentId: assessment.id,
        templateUrl: kind,
        driveFileId: file.id,
        fileUrl: fileLink(file),
        fileName,
        access: "EDIT",
      },
    });
  }
}

export async function copyCandidateDriveFiles(attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: {
      candidate: true,
      assessmentVersion: {
        include: {
          assessment: { include: { roleVersion: { include: { role: true } } } },
        },
      },
    },
  });
  if (!attempt) return;
  await prepareCandidateBlankFiles({
    candidateId: attempt.candidateId,
    assessmentId: attempt.assessmentVersion.assessment.id,
    candidateName: attempt.candidate.name,
    roleName: attempt.assessmentVersion.assessment.roleVersion.role.name,
    attemptId,
  });
}

export async function lockCandidateDriveFiles(attemptId: string) {
  const files = await prisma.candidateFile.findMany({
    where: { attemptId, access: "EDIT", driveFileId: { not: "" } },
  });
  if (files.length === 0) return;
  const token = await accessToken();
  for (const file of files) {
    if (token) {
      const listed = await driveRequest(token, `files/${file.driveFileId}/permissions?fields=permissions(id,type,role)`);
      const permissions = listed.ok
        ? ((await listed.json()) as { permissions?: { id: string; type: string; role: string }[] }).permissions ?? []
        : [];
      const anyone = permissions.find((item) => item.type === "anyone");
      if (anyone && anyone.role !== "reader") {
        const updated = await driveRequest(token, `files/${file.driveFileId}/permissions/${anyone.id}`, {
          method: "PATCH",
          body: JSON.stringify({ role: "reader" }),
        });
        if (!updated.ok) {
          console.error("Google Drive could not set the candidate file to view-only.", await updated.text());
        }
      }
      for (const permission of permissions) {
        if (permission.type === "anyone" || permission.role === "owner") continue;
        if (permission.role === "writer" || permission.role === "commenter") {
          await driveRequest(token, `files/${file.driveFileId}/permissions/${permission.id}`, {
            method: "PATCH",
            body: JSON.stringify({ role: "reader" }),
          });
        }
      }
    }
    await prisma.candidateFile.update({
      where: { id: file.id },
      data: { access: "VIEW", lockedAt: new Date() },
    });
  }
}

export async function lockExpiredCandidateFiles(attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: { assessmentVersion: { include: { assessment: { select: { durationMin: true } } } } },
  });
  if (!attempt) return;
  if (attempt.status === "SUBMITTED") {
    await lockCandidateDriveFiles(attemptId);
    return;
  }
  const duration = attempt.assessmentVersion.assessment.durationMin;
  if (duration > 0 && Date.now() - attempt.startedAt.getTime() >= duration * 60_000) {
    await lockCandidateDriveFiles(attemptId);
  }
}
