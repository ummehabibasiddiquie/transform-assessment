import JSZip from "jszip";

export async function extractDocxText(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) return "";
  const paras: string[] = [];
  const block = xml.split(/<\/w:p>/);
  for (const part of block) {
    const texts = [...part.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]);
    const line = texts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
    if (line) paras.push(line);
  }
  return paras.join("\n");
}
