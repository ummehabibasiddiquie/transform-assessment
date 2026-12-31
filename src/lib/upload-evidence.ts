import path from "path";
import JSZip from "jszip";
import { extractDocxText } from "@/lib/docx-text";
import { readWorkbookEvidence } from "@/lib/excel-score";
import { loadCandidateUploadBytes, parseStoredUploads } from "@/lib/candidate-uploads";

const SKIP_PATH = /(^|\/)(node_modules|\.git|dist|build|\.next|coverage|\.venv|venv)(\/|$)/i;
const TEXT_EXT =
  /\.(md|txt|json|js|jsx|ts|tsx|mjs|cjs|py|java|go|rb|php|html|css|scss|yml|yaml|sql|prisma|toml|xml|csv|env\.example)$/i;
const MAX_LIST = 250;
const MAX_TEXT = 20000;
const MAX_FILE_TEXT = 4000;

function clip(value: string, max: number) {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…`;
}

function entryName(name: string) {
  return name.replace(/\\/g, "/");
}

async function zipEvidence(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.entries(zip.files)
    .filter(([, entry]) => !entry.dir)
    .map(([raw, entry]) => ({ name: entryName(raw), entry }))
    .filter(({ name }) => name && !SKIP_PATH.test(name) && !name.split("/").pop()?.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = entries.map((item) => item.name);
  const byName = new Map(entries.map((item) => [item.name, item.entry]));
  const lines = [`Zip file list (${names.length} files):`, ...names.slice(0, MAX_LIST)];
  if (names.length > MAX_LIST) lines.push(`…and ${names.length - MAX_LIST} more files`);

  const preferred = [
    ...names.filter((name) => /(^|\/)readme(\.|$)/i.test(name)),
    ...names.filter((name) => /(^|\/)package\.json$/i.test(name)),
    ...names.filter((name) => TEXT_EXT.test(name) || /\.(docx|xlsx)$/i.test(name)),
  ];
  const seen = new Set<string>();
  let used = lines.join("\n").length;
  for (const name of preferred) {
    if (seen.has(name) || used >= MAX_TEXT) continue;
    seen.add(name);
    const entry = byName.get(name);
    if (!entry) continue;
    let text = "";
    try {
      if (/\.docx$/i.test(name)) {
        text = await extractDocxText(Buffer.from(await entry.async("nodebuffer")));
      } else if (/\.xlsx$/i.test(name)) {
        text = readWorkbookEvidence(Buffer.from(await entry.async("nodebuffer"))).text;
      } else if (TEXT_EXT.test(name)) {
        text = await entry.async("string");
      }
    } catch {
      text = "";
    }
    if (!text.trim()) continue;
    const block = `\n\nFile: ${name}\n${clip(text, MAX_FILE_TEXT)}`;
    if (used + block.length > MAX_TEXT) {
      lines.push(clip(block, Math.max(0, MAX_TEXT - used)));
      break;
    }
    lines.push(block);
    used += block.length;
  }
  return clip(lines.join("\n"), MAX_TEXT);
}

async function fileEvidence(name: string, bytes: Buffer) {
  const ext = path.extname(name).replace(".", "").toLowerCase();
  if (ext === "zip") return zipEvidence(bytes);
  if (ext === "docx") return clip(await extractDocxText(bytes), MAX_TEXT);
  if (ext === "xlsx" || ext === "xls") return clip(readWorkbookEvidence(bytes).text, MAX_TEXT);
  if (ext === "csv" || ext === "txt") return clip(bytes.toString("utf8"), MAX_TEXT);
  if (ext === "pdf") return "PDF uploaded. The system stored the file for staff to open. Text inside the PDF is not extracted.";
  return "File uploaded. Staff can open the original file.";
}

export async function uploadEvidenceFromResponse(contentJson: string | undefined) {
  const files = parseStoredUploads(contentJson);
  if (files.length === 0) return "";
  const blocks: string[] = [];
  for (const file of files) {
    const bytes = await loadCandidateUploadBytes(file);
    if (!bytes) {
      blocks.push(
        `Uploaded file: ${file.name} (${file.size} bytes). The system could not open this file.`,
      );
      continue;
    }
    try {
      const evidence = await fileEvidence(file.name, bytes);
      blocks.push(`Uploaded file: ${file.name} (${file.size} bytes).\n${evidence}`);
    } catch (error) {
      console.error("Could not read the uploaded candidate file.", error);
      blocks.push(
        `Uploaded file: ${file.name} (${file.size} bytes). The system could not read the contents.`,
      );
    }
  }
  return blocks.join("\n\n");
}
