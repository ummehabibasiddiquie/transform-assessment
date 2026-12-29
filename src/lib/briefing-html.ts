function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function listItem(line: string) {
  const bullet = line.match(/^[-*•]\s+(.*)$/);
  if (bullet) return { kind: "ul" as const, text: bullet[1] };
  const numbered = line.match(/^\d+[.)]\s+(.*)$/);
  if (numbered) return { kind: "ol" as const, text: numbered[1] };
  return null;
}

function tableCells(line: string) {
  if (!line.includes("|")) return null;
  const cells = line.split("|").map((cell) => cell.trim()).filter(Boolean);
  return cells.length >= 3 ? cells : null;
}

function briefingPointHtml(text: string) {
  const labeled = text.match(/^([^:]{2,80}):\s+(.+)$/);
  if (labeled) {
    return `<strong>${escapeHtml(labeled[1])}</strong> ${escapeHtml(labeled[2])}`;
  }
  const named = text.match(/^(.{2,70}?)\s+(\([^)]+\)(?:\s+.+)?)$/);
  if (named) {
    return `<strong>${escapeHtml(named[1])}</strong> ${escapeHtml(named[2])}`;
  }
  const lead = text.match(/^(.{8,55}?)\s+(with|on|walking|covering|detailing)\b(.*)$/i);
  if (lead) {
    return `<strong>${escapeHtml(lead[1])}</strong> ${escapeHtml(` ${lead[2]}${lead[3]}`)}`;
  }
  return escapeHtml(text);
}

function isHeading(line: string) {
  const text = line.trim();
  if (!text || text.length > 90) return false;
  if (listItem(text) || tableCells(text)) return false;
  if (/[.?!]$/.test(text)) return false;
  return true;
}

function isDataLine(line: string) {
  const text = line.trim();
  if (!text || isHeading(text) || listItem(text) || tableCells(text)) return false;
  return text.length <= 140 && !/[.?!]$/.test(text);
}

export function briefingToHtml(source: string) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let index = 0;

  const flushParagraph = (parts: string[]) => {
    const text = parts.join(" ").trim();
    if (text) html.push(`<p>${escapeHtml(text)}</p>`);
    parts.length = 0;
  };

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    const item = listItem(line);
    if (item) {
      const kind = item.kind;
      const items: string[] = [];
      while (index < lines.length) {
        const next = listItem(lines[index].trim());
        if (!next || next.kind !== kind) break;
        items.push(`<li>${briefingPointHtml(next.text)}</li>`);
        index += 1;
      }
      html.push(`<${kind}>${items.join("")}</${kind}>`);
      continue;
    }

    const cells = tableCells(line);
    if (cells) {
      const rows: string[][] = [];
      while (index < lines.length) {
        const next = tableCells(lines[index].trim());
        if (!next) break;
        rows.push(next);
        index += 1;
      }
      const body = rows
        .map((row) => {
          const [first, ...rest] = row;
          return `<tr><th>${escapeHtml(first)}</th>${rest
            .map((cell) => `<td>${escapeHtml(cell)}</td>`)
            .join("")}</tr>`;
        })
        .join("");
      html.push(`<div class="briefing-table"><table><tbody>${body}</tbody></table></div>`);
      continue;
    }

    if (isHeading(line)) {
      html.push(`<h3>${escapeHtml(line)}</h3>`);
      index += 1;
      continue;
    }

    if (isDataLine(line)) {
      const items: string[] = [];
      while (index < lines.length && isDataLine(lines[index])) {
        items.push(`<li>${escapeHtml(lines[index].trim())}</li>`);
        index += 1;
      }
      html.push(
        items.length > 1
          ? `<ul>${items.join("")}</ul>`
          : `<p>${items[0]?.replace(/^<li>/, "").replace(/<\/li>$/, "") ?? ""}</p>`,
      );
      continue;
    }

    const parts: string[] = [];
    while (index < lines.length) {
      const current = lines[index].trim();
      if (!current || listItem(current) || tableCells(current) || isHeading(current) || isDataLine(current)) {
        break;
      }
      parts.push(current);
      index += 1;
    }
    flushParagraph(parts);
  }

  return html.join("");
}
