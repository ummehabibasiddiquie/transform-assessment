export function parseBriefingFiles(stored: string): string[] {
  const text = stored.trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => String(item).trim())
        .filter((item) => item && !item.includes(".."));
    } catch {
      return [];
    }
  }
  return text.includes("..") ? [] : [text];
}

export function serializeBriefingFiles(paths: string[]) {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return "";
  if (unique.length === 1) return unique[0];
  return JSON.stringify(unique);
}

export function briefingDisplayName(relative: string) {
  const base = relative.split("/").pop() ?? relative;
  return base.replace(/^\d+-/, "");
}

export function candidateOpenFiles(assessment: {
  hasFile?: boolean | null;
  briefingFile?: string | null;
}) {
  if (!assessment.hasFile) return [];
  return parseBriefingFiles(assessment.briefingFile ?? "");
}

export function safeFileLink(value: string) {
  const text = value.trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function parseFileLinks(stored: string) {
  const text = stored.trim();
  if (!text) return [];
  const raw = text.startsWith("[")
    ? (() => {
        try {
          const parsed = JSON.parse(text) as unknown;
          return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
        } catch {
          return [];
        }
      })()
    : [text];
  return [...new Set(raw.map((item) => safeFileLink(item)).filter((item): item is string => Boolean(item)))];
}

export function serializeFileLinks(links: string[]) {
  const clean = [...new Set(links.map((item) => safeFileLink(item)).filter((item): item is string => Boolean(item)))];
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}

export function fileLinkLabel(link: string) {
  try {
    const url = new URL(link);
    const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
    if (name && /\.(docx?|xlsx?|pdf|csv|zip)$/i.test(name)) return name;
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "Open the assessment file";
  }
}

export function isSafeBriefingPath(relative: string) {
  const parts = relative.split("/").filter(Boolean);
  return (
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => part && !part.includes(".."))
  );
}
