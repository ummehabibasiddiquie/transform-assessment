export function safeFilePart(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "Candidate";
}

export function indiaFileStamp(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const piece = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${piece("year")}-${piece("month")}-${piece("day")} ${piece("hour")}-${piece("minute")}-${piece("second")} IST`;
}

export function candidateBlankFileName(input: {
  candidateName: string;
  roleName: string;
  label: "Excel" | "Word";
  extension: "xlsx" | "docx";
  at?: Date;
}) {
  return `${safeFilePart(input.candidateName)} - ${safeFilePart(input.roleName)} - ${input.label} - ${indiaFileStamp(input.at)}.${input.extension}`;
}

export function candidateDriveFileName(input: {
  candidateName: string;
  roleName: string;
  label: "Sheet" | "Doc";
  at?: Date;
}) {
  return `${safeFilePart(input.candidateName)} - ${safeFilePart(input.roleName)} - ${input.label} - ${indiaFileStamp(input.at)}`;
}

export function candidateUploadFileName(input: {
  candidateName: string;
  roleName: string;
  originalName: string;
  at?: Date;
}) {
  const original = safeFilePart(input.originalName.replace(/\.[^.]+$/, "") || "file");
  const extension = input.originalName.includes(".")
    ? input.originalName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin"
    : "bin";
  return `${safeFilePart(input.candidateName)} - ${safeFilePart(input.roleName)} - ${indiaFileStamp(input.at)} - ${original}.${extension}`;
}
