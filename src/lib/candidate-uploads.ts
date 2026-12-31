import { mkdir, readdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/db";
import { parseJson } from "@/lib/json";
import {
  downloadDriveFile,
  findDriveFileByHint,
  findDriveFileByName,
  storeCandidateUpload,
} from "@/lib/onedrive";

export type StoredUpload = {
  name: string;
  size: number;
  stored: string;
  driveFileId?: string;
};

export function uploadsRoot() {
  const configured = process.env.UPLOADS_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "uploads");
}

export function candidateUploadDiskPath(stored: string) {
  const parts = stored.split("/").filter(Boolean);
  return path.join(uploadsRoot(), "candidate", ...parts);
}

export function parseStoredUploads(contentJson: string | undefined): StoredUpload[] {
  const content = parseJson<Record<string, unknown>>(contentJson ?? "{}", {});
  if (!Array.isArray(content.files)) return [];
  return content.files.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const file = item as {
      name?: unknown;
      size?: unknown;
      stored?: unknown;
      driveFileId?: unknown;
    };
    if (typeof file.stored !== "string" || !file.stored) return [];
    return [
      {
        name: typeof file.name === "string" ? file.name : "Uploaded file",
        size: typeof file.size === "number" ? file.size : 0,
        stored: file.stored,
        driveFileId: typeof file.driveFileId === "string" ? file.driveFileId : "",
      },
    ];
  });
}

export function publicUpload(file: StoredUpload) {
  return { name: file.name, size: file.size, stored: file.stored };
}

export function attachmentDisposition(fileName: string) {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "") || "download";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function saveCandidateUploadBytes(stored: string, bytes: Buffer) {
  const disk = candidateUploadDiskPath(stored);
  await mkdir(path.dirname(disk), { recursive: true });
  await writeFile(disk, bytes);
}

function storedParts(stored: string) {
  const parts = stored.split("/").filter(Boolean);
  if (parts.length !== 3 || parts.some((part) => part.includes(".."))) return null;
  return { attemptId: parts[0], taskId: parts[1], fileName: parts[2] };
}

function originalNameHint(file: StoredUpload) {
  const fromDisplay = file.name.split(" - ").pop()?.trim() ?? "";
  if (fromDisplay) return fromDisplay;
  return storedParts(file.stored)?.fileName.replace(/^\d+-/, "") ?? "";
}

async function readDiskUpload(file: StoredUpload) {
  try {
    return await readFile(candidateUploadDiskPath(file.stored));
  } catch {
    // The exact saved name can be missing after a move. Look in the same task folder.
  }
  const parts = storedParts(file.stored);
  if (!parts) return null;
  const folder = path.join(uploadsRoot(), "candidate", parts.attemptId, parts.taskId);
  try {
    const names = await readdir(folder);
    const wanted = file.name.trim().toLowerCase();
    const storedName = parts.fileName.toLowerCase();
    const match =
      names.find((name) => name.toLowerCase() === storedName) ??
      names.find((name) => wanted && name.toLowerCase().endsWith(wanted)) ??
      (names.length === 1 ? names[0] : "");
    if (!match) return null;
    return await readFile(path.join(folder, match));
  } catch {
    return null;
  }
}

async function persistDriveFileId(file: StoredUpload, driveFileId: string) {
  const parts = storedParts(file.stored);
  if (!parts || !driveFileId) return;
  const response = await prisma.response.findUnique({
    where: { attemptId_taskId: { attemptId: parts.attemptId, taskId: parts.taskId } },
    select: { contentJson: true },
  });
  if (!response) return;
  const content = parseJson<Record<string, unknown>>(response.contentJson ?? "{}", {});
  const files = parseStoredUploads(response.contentJson).map((item) =>
    item.stored === file.stored ? { ...item, driveFileId } : item,
  );
  content.files = files;
  await prisma.response.update({
    where: { attemptId_taskId: { attemptId: parts.attemptId, taskId: parts.taskId } },
    data: { contentJson: JSON.stringify(content) },
  });
}

async function copyToOneDrive(file: StoredUpload, bytes: Buffer) {
  if (file.driveFileId) return file.driveFileId;
  try {
    const driveFileId = await storeCandidateUpload(file.name, bytes);
    if (driveFileId) await persistDriveFileId(file, driveFileId);
    return driveFileId;
  } catch (error) {
    console.error("OneDrive could not store the recovered candidate upload.", error);
    return "";
  }
}

export async function loadCandidateUploadBytes(file: StoredUpload) {
  const diskBytes = await readDiskUpload(file);
  if (diskBytes) {
    await copyToOneDrive(file, diskBytes);
    return diskBytes;
  }

  if (file.driveFileId) {
    const byId = await downloadDriveFile(file.driveFileId);
    if (byId) {
      await saveCandidateUploadBytes(file.stored, byId).catch(() => undefined);
      return byId;
    }
  }

  const names = [file.name, storedParts(file.stored)?.fileName ?? ""].filter(Boolean);
  for (const name of names) {
    const found = await findDriveFileByName(name);
    if (!found) continue;
    await persistDriveFileId(file, found.id);
    await saveCandidateUploadBytes(file.stored, found.bytes).catch(() => undefined);
    return found.bytes;
  }

  const hint = originalNameHint(file);
  if (hint) {
    const found = await findDriveFileByHint(hint, file.name);
    if (found) {
      await persistDriveFileId(file, found.id);
      await saveCandidateUploadBytes(file.stored, found.bytes).catch(() => undefined);
      return found.bytes;
    }
  }
  return null;
}
