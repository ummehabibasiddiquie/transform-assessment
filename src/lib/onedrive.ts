// Live path: blank Excel and Word files in the tfshr OneDrive.
// Google Drive is parked in src/lib/google-drive.ts.
import { createSign, randomUUID, X509Certificate } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/db";
import { candidateBlankFileName } from "@/lib/candidate-file-name";

const BLANK_SHEET = "blank-sheet";
const BLANK_DOC = "blank-doc";
const GRAPH = "https://graph.microsoft.com/v1.0";

type GraphItem = {
  id: string;
  name?: string;
  webUrl?: string;
  parentReference?: { driveId?: string };
};

type GraphLink = {
  link?: { webUrl?: string };
};

function driveUser() {
  return (
    process.env.MICROSOFT_DRIVE_USER?.trim() ||
    "tfshr@transformsolution.net"
  );
}

function folderName() {
  return process.env.MICROSOFT_DRIVE_FOLDER?.trim() || "CAT Files";
}

function encodedFolderPath() {
  return folderName()
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

function certFile(envName: string, fallback: string) {
  const configured = process.env[envName]?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), fallback);
}

function certificateCredential() {
  try {
    const certPem = readFileSync(certFile("MICROSOFT_CERT_PATH", "certs/cat-onedrive.cer"));
    const privateKey = readFileSync(certFile("MICROSOFT_CERT_KEY_PATH", "certs/cat-onedrive-key.pem"));
    const certificate = new X509Certificate(certPem);
    const expected = process.env.MICROSOFT_CERT_THUMBPRINT?.replace(/[^a-fA-F0-9]/g, "").toUpperCase();
    const actual = certificate.fingerprint.replace(/:/g, "").toUpperCase();
    if (expected && expected !== actual) return null;
    return {
      privateKey,
      x5t: Buffer.from(actual, "hex").toString("base64url"),
    };
  } catch {
    return null;
  }
}

function credentials() {
  const tenant = process.env.MICROSOFT_TENANT_ID?.trim() || "transformsolution.net";
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() || "";
  const certificate = certificateCredential();
  const user = driveUser();
  if (!clientId || !user || (!clientSecret && !certificate)) return null;
  return { tenant, clientId, clientSecret, certificate, user };
}

function clientAssertion(config: {
  tenant: string;
  clientId: string;
  certificate: { privateKey: Buffer; x5t: string };
}) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT", x5t: config.certificate.x5t })}.${encode({
    aud: `https://login.microsoftonline.com/${config.tenant}/oauth2/v2.0/token`,
    iss: config.clientId,
    sub: config.clientId,
    jti: randomUUID(),
    nbf: now,
    exp: now + 600,
  })}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(config.certificate.privateKey).toString("base64url")}`;
}

export function oneDriveConfigured() {
  return credentials() != null;
}

export function assessmentNeedsBlankFiles(assessment: {
  needsBlankSheet?: boolean | null;
  needsBlankDoc?: boolean | null;
}) {
  return Boolean(assessment.needsBlankSheet || assessment.needsBlankDoc);
}

let cachedToken = "";
let cachedTokenUntil = 0;

async function accessToken() {
  const config = credentials();
  if (!config) return null;
  if (cachedToken && Date.now() < cachedTokenUntil) return cachedToken;
  const body = new URLSearchParams({
    client_id: config.clientId,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  if (config.certificate) {
    body.set("client_assertion_type", "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    body.set("client_assertion", clientAssertion({
      tenant: config.tenant,
      clientId: config.clientId,
      certificate: config.certificate,
    }));
  } else {
    body.set("client_secret", config.clientSecret);
  }
  const response = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
  );
  if (!response.ok) {
    console.error("OneDrive sign-in failed.", await response.text());
    return null;
  }
  const tokenBody = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!tokenBody.access_token) return null;
  cachedToken = tokenBody.access_token;
  cachedTokenUntil = Date.now() + Math.max(60, (tokenBody.expires_in ?? 3600) - 120) * 1000;
  return cachedToken;
}

async function graph(token: string, path: string, init: RequestInit = {}) {
  return fetch(`${GRAPH}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body instanceof Uint8Array || init.body instanceof Buffer
        ? {}
        : { "Content-Type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });
}

async function graphAbsolute(token: string, url: string) {
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

function blankWorkbook() {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[]]), "Sheet1");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function blankDocument() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p/></w:body>
</w:document>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "uint8array" }));
}

async function ensureFolder(token: string, user: string) {
  const name = folderName();
  const encodedUser = encodeURIComponent(user);
  const encodedPath = encodedFolderPath();
  const existing = await graph(
    token,
    `/users/${encodedUser}/drive/root:/${encodedPath}`,
  );
  if (existing.ok) return (await existing.json()) as GraphItem;
  const created = await graph(token, `/users/${encodedUser}/drive/root/children`, {
    method: "POST",
    body: JSON.stringify({
      name,
      folder: {},
      "@microsoft.graph.conflictBehavior": "fail",
    }),
  });
  if (created.ok) return (await created.json()) as GraphItem;
  const again = await graph(
    token,
    `/users/${encodedUser}/drive/root:/${encodedPath}`,
  );
  if (!again.ok) {
    throw new Error("OneDrive could not open the CAT Files folder.");
  }
  return (await again.json()) as GraphItem;
}

async function createLink(token: string, driveId: string, itemId: string, type: "edit" | "view") {
  for (const scope of ["anonymous", "organization"]) {
    const response = await graph(token, `/drives/${driveId}/items/${itemId}/createLink`, {
      method: "POST",
      body: JSON.stringify({ type, scope }),
    });
    if (response.ok) {
      const body = (await response.json()) as GraphLink;
      if (body.link?.webUrl) return body.link.webUrl;
    }
  }
  return "";
}

async function uploadBytes(
  token: string,
  user: string,
  folder: GraphItem,
  fileName: string,
  bytes: Buffer,
) {
  const path = `/users/${encodeURIComponent(user)}/drive/items/${folder.id}:/${encodeURIComponent(fileName)}:/content`;
  const uploaded = await graph(token, path, {
    method: "PUT",
    headers: {
      "Content-Type": "application/octet-stream",
    },
    body: new Uint8Array(bytes),
  });
  if (!uploaded.ok) {
    throw new Error("OneDrive could not save the candidate file.");
  }
  return (await uploaded.json()) as GraphItem;
}

async function uploadBlankFile(
  token: string,
  user: string,
  folder: GraphItem,
  fileName: string,
  bytes: Buffer,
) {
  const driveId = folder.parentReference?.driveId;
  const item = await uploadBytes(token, user, folder, fileName, bytes);
  const itemDrive = item.parentReference?.driveId || driveId;
  if (!itemDrive) {
    throw new Error("OneDrive created the file, but the file location was missing.");
  }
  const editUrl = await createLink(token, itemDrive, item.id, "edit");
  if (!editUrl) {
    throw new Error("OneDrive created the file, but could not give the candidate edit access.");
  }
  return { item, driveId: itemDrive, editUrl };
}

export async function downloadDriveFile(driveFileId: string) {
  const config = credentials();
  const token = await accessToken();
  if (!config || !token || !driveFileId) return null;
  const response = await graph(
    token,
    `/users/${encodeURIComponent(config.user)}/drive/items/${driveFileId}/content`,
  );
  if (!response.ok) {
    console.error("OneDrive could not open the candidate file.", await response.text());
    return null;
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function downloadCandidateWorkbook(driveFileId: string) {
  return downloadDriveFile(driveFileId);
}

export async function downloadDriveFileByName(fileName: string) {
  const found = await findDriveFileByName(fileName);
  return found?.bytes ?? null;
}

async function listDriveFolderFiles(token: string, user: string, folderId: string) {
  const items: GraphItem[] = [];
  let nextPath: string | null =
    `/users/${encodeURIComponent(user)}/drive/items/${folderId}/children?$select=id,name&$top=200`;
  while (nextPath) {
    const response = nextPath.startsWith("http")
      ? await graphAbsolute(token, nextPath)
      : await graph(token, nextPath);
    if (!response.ok) break;
    const body = (await response.json()) as {
      value?: GraphItem[];
      "@odata.nextLink"?: string;
    };
    items.push(...(body.value ?? []));
    nextPath = body["@odata.nextLink"] ?? null;
  }
  return items;
}

export async function findDriveFileByName(fileName: string) {
  const config = credentials();
  const token = await accessToken();
  const cleanName = fileName.trim();
  if (!config || !token || !cleanName || cleanName.includes("/") || cleanName.includes("..")) {
    return null;
  }
  const encodedPath = encodedFolderPath();
  const byPath = await graph(
    token,
    `/users/${encodeURIComponent(config.user)}/drive/root:/${encodedPath}/${encodeURIComponent(cleanName)}`,
  );
  if (byPath.ok) {
    const item = (await byPath.json()) as GraphItem;
    const bytes = item.id ? await downloadDriveFile(item.id) : null;
    if (item.id && bytes) return { id: item.id, name: item.name || cleanName, bytes };
  }
  try {
    const folder = await ensureFolder(token, config.user);
    const listed = await listDriveFolderFiles(token, config.user, folder.id);
    const match =
      listed.find((item) => item.name === cleanName) ??
      listed.find((item) => item.name?.toLowerCase() === cleanName.toLowerCase());
    if (!match?.id) return null;
    const bytes = await downloadDriveFile(match.id);
    if (!bytes) return null;
    return { id: match.id, name: match.name || cleanName, bytes };
  } catch (error) {
    console.error("OneDrive could not look up the candidate file.", error);
    return null;
  }
}

export async function findDriveFileByHint(hint: string, preferName = "") {
  const config = credentials();
  const token = await accessToken();
  const query = hint.trim();
  if (!config || !token || query.length < 4) return null;
  try {
    const folder = await ensureFolder(token, config.user);
    const listed = await listDriveFolderFiles(token, config.user, folder.id);
    const lowerHint = query.toLowerCase();
    const lowerPrefer = preferName.trim().toLowerCase();
    const match =
      listed.find((item) => (item.name || "").toLowerCase() === lowerPrefer) ??
      listed.find((item) => (item.name || "").toLowerCase().includes(lowerHint));
    if (!match?.id) return null;
    const bytes = await downloadDriveFile(match.id);
    if (!bytes) return null;
    return { id: match.id, name: match.name || query, bytes };
  } catch (error) {
    console.error("OneDrive could not search for the candidate file.", error);
    return null;
  }
}

export async function storeCandidateUpload(fileName: string, bytes: Buffer) {
  const config = credentials();
  const token = await accessToken();
  if (!config || !token) return "";
  const folder = await ensureFolder(token, config.user);
  const item = await uploadBytes(token, config.user, folder, fileName, bytes);
  return item.id || "";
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
  if (!config || !token) {
    throw new Error("OneDrive is not set up, so a blank Excel or Word file cannot be created for this candidate.");
  }

  const folder = await ensureFolder(token, config.user);
  for (const kind of missing) {
    const excel = kind === BLANK_SHEET;
    const fileName = candidateBlankFileName({
      candidateName: input.candidateName,
      roleName: input.roleName,
      label: excel ? "Excel" : "Word",
      extension: excel ? "xlsx" : "docx",
    });
    const bytes = excel ? blankWorkbook() : await blankDocument();
    const created = await uploadBlankFile(token, config.user, folder, fileName, bytes);
    await prisma.candidateFile.create({
      data: {
        candidateId: input.candidateId,
        attemptId: input.attemptId ?? null,
        assessmentId: assessment.id,
        templateUrl: kind,
        driveFileId: created.item.id,
        fileUrl: created.editUrl,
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

async function lockOneFile(token: string, user: string, driveFileId: string) {
  const encodedUser = encodeURIComponent(user);
  const itemResponse = await graph(token, `/users/${encodedUser}/drive/items/${driveFileId}`);
  if (!itemResponse.ok) return "";
  const item = (await itemResponse.json()) as GraphItem;
  const driveId = item.parentReference?.driveId;
  if (!driveId) return item.webUrl ?? "";
  const listed = await graph(token, `/drives/${driveId}/items/${driveFileId}/permissions`);
  const permissions = listed.ok
    ? ((await listed.json()) as { value?: { id: string; roles?: string[]; link?: { scope?: string } }[] }).value ?? []
    : [];
  for (const permission of permissions) {
    if (!permission.link || permission.roles?.includes("read")) continue;
    await graph(token, `/drives/${driveId}/items/${driveFileId}/permissions/${permission.id}`, {
      method: "DELETE",
    });
  }
  return (await createLink(token, driveId, driveFileId, "view")) || item.webUrl || "";
}

export async function lockCandidateDriveFiles(attemptId: string) {
  const files = await prisma.candidateFile.findMany({
    where: { attemptId, access: "EDIT", driveFileId: { not: "" } },
  });
  if (files.length === 0) return;
  const config = credentials();
  const token = await accessToken();
  for (const file of files) {
    let fileUrl = file.fileUrl;
    if (config && token) {
      try {
        const viewUrl = await lockOneFile(token, config.user, file.driveFileId);
        if (viewUrl) fileUrl = viewUrl;
      } catch (error) {
        console.error("OneDrive could not set the candidate file to view-only.", error);
      }
    }
    await prisma.candidateFile.update({
      where: { id: file.id },
      data: { access: "VIEW", lockedAt: new Date(), fileUrl },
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
