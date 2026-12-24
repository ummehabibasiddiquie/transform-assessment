import * as XLSX from "xlsx";

export type WorkbookEvidence = {
  text: string;
  formulaCount: number;
  valueCount: number;
};

export type ExcelTaskMark = {
  mark: number;
  reason: string;
};

const MARK = { CORRECT: 1, PARTLY: 0.5, WRONG: 0 } as const;

export const EXCEL_UNREACHABLE =
  "Excel check: the system could not reach the candidate Excel file.";

export function isExcelScoredTask(
  task: { allowUpload?: boolean | null; instructions?: string | null },
  assessment: { needsBlankSheet?: boolean | null },
) {
  if (!assessment.needsBlankSheet) return false;
  if (task.allowUpload) return true;
  return /workbook|excel|\.xlsx|google sheet|spreadsheet/i.test(task.instructions ?? "");
}

export function readWorkbookEvidence(bytes: Buffer): WorkbookEvidence {
  const book = XLSX.read(bytes, { type: "buffer", cellFormula: true });
  const lines: string[] = [];
  let formulaCount = 0;
  let valueCount = 0;
  for (const sheetName of book.SheetNames) {
    const sheet = book.Sheets[sheetName];
    if (!sheet) continue;
    lines.push(`Sheet: ${sheetName}`);
    const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
    for (let row = range.s.r; row <= range.e.r; row += 1) {
      const cells: string[] = [];
      for (let col = range.s.c; col <= range.e.c; col += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = sheet[address] as XLSX.CellObject | undefined;
        if (!cell) continue;
        const formula = typeof cell.f === "string" ? cell.f.trim() : "";
        const value = cell.w ?? (cell.v == null ? "" : String(cell.v));
        if (!formula && !String(value).trim()) continue;
        valueCount += 1;
        if (formula) {
          formulaCount += 1;
          cells.push(`${address}=${formula} -> ${value}`);
        } else {
          cells.push(`${address}=${value}`);
        }
      }
      if (cells.length > 0) lines.push(cells.join(" | "));
    }
  }
  return {
    text: lines.join("\n").slice(0, 20000),
    formulaCount,
    valueCount,
  };
}

function initialKey(answerKey: string) {
  const cut = answerKey.search(/\[PRIVATE|Expected_Live\.csv/i);
  return cut >= 0 ? answerKey.slice(0, cut) : answerKey;
}

function expectedMetrics(answerKey: string) {
  const key = initialKey(answerKey);
  const start = key.search(/Expected_Initial\.csv/i);
  const block = start >= 0 ? key.slice(start) : key;
  const metrics: { name: string; value: number }[] = [];
  for (const line of block.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-z][a-z0-9_]+)\s*,\s*(-?\d+(?:\.\d+)?)$/i);
    if (!match) continue;
    if (match[1].toLowerCase() === "metric") continue;
    metrics.push({ name: match[1].toLowerCase(), value: Number(match[2]) });
  }
  return metrics;
}

function expectedOutputRows(answerKey: string) {
  const rows: string[][] = [];
  for (const line of initialKey(answerKey).split(/\r?\n/)) {
    const match = line.trim().match(/^\[(.*)\]$/);
    if (!match) continue;
    const cells = match[1]
      .split(",")
      .map((cell) => cell.trim().replace(/^"|"$/g, ""))
      .filter((cell) => cell && cell.toLowerCase() !== "null");
    if (cells.length >= 2) rows.push(cells);
  }
  return rows;
}

function normalise(value: string) {
  return value.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function numbersIn(text: string) {
  return [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
}

function numberFound(values: number[], expected: number) {
  const tolerance = Number.isInteger(expected) ? 0 : 0.011;
  return values.some((value) => Math.abs(value - expected) <= tolerance);
}

function labelFound(text: string, metric: string) {
  const label = normalise(metric.replace(/_usd$|_pct$/i, ""));
  return normalise(text).includes(label);
}

function scoreMetrics(workbook: WorkbookEvidence, metrics: { name: string; value: number }[]): ExcelTaskMark {
  if (workbook.valueCount === 0) {
    return { mark: MARK.WRONG, reason: "Excel check: the candidate Excel file is empty." };
  }
  const values = numbersIn(workbook.text);
  const found = metrics.filter(
    (metric) => numberFound(values, metric.value) && labelFound(workbook.text, metric.name),
  );
  const strong = metrics.filter((metric) => !Number.isInteger(metric.value) || metric.value >= 10);
  const strongFound = strong.filter((metric) => found.includes(metric));
  if (found.length === metrics.length && (workbook.formulaCount > 0 || strongFound.length === strong.length)) {
    const formulaNote =
      workbook.formulaCount > 0
        ? `${workbook.formulaCount} formulas were found.`
        : "The expected figures are present.";
    return {
      mark: MARK.CORRECT,
      reason: `Excel check: all ${metrics.length} expected initial metrics are in the workbook. ${formulaNote}`,
    };
  }
  if (strongFound.length > 0 || found.length >= Math.ceil(metrics.length / 2)) {
    return {
      mark: MARK.PARTLY,
      reason: `Excel check: ${found.length} of ${metrics.length} expected initial metrics are in the workbook.`,
    };
  }
  return {
    mark: MARK.WRONG,
    reason: "Excel check: the expected initial metrics were not found in the candidate Excel file.",
  };
}

function scoreOutputRows(workbook: WorkbookEvidence, writtenAnswer: string, rows: string[][]): ExcelTaskMark {
  const text = normalise(`${workbook.text}\n${writtenAnswer}`);
  if (!text) {
    return { mark: MARK.WRONG, reason: "Excel check: no prompt output was found in the Excel file." };
  }
  const matched = rows.filter((row) => {
    const id = normalise(row[0] ?? "");
    const distinctive = row.slice(1).filter((cell) => cell.length >= 3);
    return Boolean(id) && text.includes(id) && distinctive.some((cell) => text.includes(normalise(cell)));
  });
  const hasPrompt = /prompt|message_id|missing_info|issue_type|issue_category/.test(text);
  if (matched.length === rows.length && hasPrompt) {
    return {
      mark: MARK.CORRECT,
      reason: `Excel check: all ${rows.length} expected prompt results are in the candidate work, with the prompt evidence.`,
    };
  }
  if (matched.length > 0) {
    return {
      mark: MARK.PARTLY,
      reason: `Excel check: ${matched.length} of ${rows.length} expected prompt results are in the candidate work.`,
    };
  }
  return {
    mark: MARK.WRONG,
    reason: "Excel check: the expected prompt results were not found in the candidate Excel file.",
  };
}

export function scoreExcelTask(input: {
  answerKey: string;
  workbook: WorkbookEvidence | null;
  writtenAnswer: string;
}): ExcelTaskMark | null {
  if (!input.workbook) {
    return {
      mark: MARK.WRONG,
      reason: EXCEL_UNREACHABLE,
    };
  }
  const metrics = expectedMetrics(input.answerKey);
  if (metrics.length > 0) return scoreMetrics(input.workbook, metrics);
  const rows = expectedOutputRows(input.answerKey);
  if (rows.length > 0) return scoreOutputRows(input.workbook, input.writtenAnswer, rows);
  return null;
}

export function workbookAnswer(workbook: WorkbookEvidence | null, writtenAnswer: string) {
  const sheet = workbook?.text.trim()
    ? `Excel workbook:\n${workbook.text}`
    : "Excel workbook: (empty or not available)";
  return [writtenAnswer.trim(), sheet].filter(Boolean).join("\n\n");
}
