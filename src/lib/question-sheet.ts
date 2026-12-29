import type { PrismaClient } from "@prisma/client";
import * as XLSX from "xlsx";
import {
  findActiveRoleByNameLevel,
  isPlaceholderRoleCode,
  parseTestMinutes,
  publishTrackAssessmentPaper,
} from "./assemble";
import { parseChoices } from "./question-shape";

const RESPONSE_TYPES = new Set([
  "MCQ",
  "MULTI_SELECT",
  "RANKING",
  "ORDERING",
  "CLASSIFICATION",
  "MATCHING",
  "NUMERIC",
  "SHORT",
  "PRACTICAL",
]);

const RESPONSE_ALIASES: Record<string, string> = {
  SHORT_RESPONSE: "SHORT",
  SHORT_ANSWER: "SHORT",
  WRITTEN: "SHORT",
};

function jsonSheetRows(sheet: XLSX.WorkSheet) {
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: false,
  });
}

function isRolesSheetName(name: string) {
  return /^(roles|role_library|01_role_library)$/i.test(name.trim());
}

function isRolesSheet(name: string, rows: Record<string, unknown>[]) {
  if (isRolesSheetName(name)) return true;
  if (/^rules$/i.test(name.trim()) || /^briefing$/i.test(name.trim())) return false;
  const hasRole = rows.some((row) => "Role_Code" in row || "Track_ID" in row);
  const hasTest = rows.some((row) => "Test_Min" in row || "Paper_Min" in row || "Duration_Min" in row);
  const hasKind = rows.some((row) => "Paper_Type" in row || "Kind" in row);
  const hasQuestion = rows.some((row) => "Question" in row || "Prompt" in row);
  return hasRole && (hasTest || hasKind) && !hasQuestion;
}

export function isQuestionWorkbook(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  return workbook.SheetNames.some((name) => {
    const rows = jsonSheetRows(workbook.Sheets[name]);
    if (isRolesSheet(name, rows)) return true;
    return rows.some((row) => "Question" in row && "Role_Code" in row && "Module" in row);
  });
}

const MODULES = new Set(["ROLE"]);

export type ImportMode = "add" | "replace";

export type QuestionSheetResult = {
  roles: number;
  created: number;
  updated: number;
  retired: number;
  replaceSkipped: boolean;
  sections: string[];
  errors: string[];
  roleCodes: string[];
  importedSourceIds: string[];
};

function cell(row: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value != null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function yes(value: string) {
  const text = value.toLowerCase();
  return text === "yes" || text === "y" || text === "true" || text === "1";
}

function sheetRows(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const rows: { sheet: string; line: number; row: Record<string, unknown> }[] = [];
  for (const name of workbook.SheetNames) {
    if (/^rules$/i.test(name.trim()) || /^briefing$/i.test(name.trim())) continue;
    const sheetRowsList = jsonSheetRows(workbook.Sheets[name]);
    if (isRolesSheet(name, sheetRowsList)) continue;
    const isQuestionSheet = sheetRowsList.some(
      (row) => "Question" in row || "Prompt" in row || "Item_ID" in row,
    );
    if (!isQuestionSheet) continue;
    sheetRowsList.forEach((row, index) => rows.push({ sheet: name, line: index + 2, row }));
  }
  return rows;
}

/** Briefing text for the paper. A role-page upload keeps every Briefing row for that assessment. */
export function workbookBriefingText(buffer: Buffer, target = "") {
  const lines: string[] = [];
  for (const { row } of briefingSheetRows(buffer)) {
    const sheetCode = cell(row, "Role_Code", "Track_ID") || target;
    const section = cell(row, "Section", "Heading");
    const content = cell(row, "Content", "Text", "Body", "Scenario");
    if ((!sheetCode && !target) || (!section && !content)) continue;
    if (!target && sheetCode === "COMMON") continue;
    if (section) lines.push(section);
    if (content) lines.push(content, "");
  }
  return lines.join("\n").trim();
}

function briefingSheetRows(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const rows: { sheet: string; line: number; row: Record<string, unknown> }[] = [];
  for (const name of workbook.SheetNames) {
    if (!/^briefing$/i.test(name.trim())) continue;
    const sheetRowsList = jsonSheetRows(workbook.Sheets[name]);
    sheetRowsList.forEach((row, index) => rows.push({ sheet: name, line: index + 2, row }));
  }
  return rows;
}

/** Rejects files that are not the CAT template shape so we do not invent missing sections. */
export function questionFileBlocker(
  buffer: Buffer,
  extraPackFiles = 0,
  targetRoleCode = "",
): string | null {
  const roleRows = roleLibraryRows(buffer);
  const questions = sheetRows(buffer);
  const briefing = briefingSheetRows(buffer);
  const filledRoles = roleRows.filter((item) => {
    const code = cell(item.row, "Role_Code", "Track_ID");
    return code && code !== "COMMON";
  });
  if (filledRoles.length === 0 && !targetRoleCode) {
    return "This Excel has no Roles sheet with Role_Code, Role_Name, Level, Test_Min, and Paper_Type. Download the assessment template and keep those column names.";
  }
  const filledQuestions = questions.filter((item) => {
    const title = cell(item.row, "Title");
    const prompt = cell(item.row, "Question", "Prompt");
    const code = cell(item.row, "Role_Code", "Track_ID") || targetRoleCode;
    const moduleName = cell(item.row, "Module") || "ROLE";
    return title && prompt && moduleName === "ROLE" && Boolean(code);
  });
  if (filledQuestions.length === 0) {
    return "This Excel has no task rows. Use Title and Question columns from the assessment template Tasks sheet.";
  }
  const briefingFilled = briefing.some(
    (item) => cell(item.row, "Content", "Text", "Body", "Scenario") || cell(item.row, "Section", "Heading"),
  );
  if (!briefingFilled && extraPackFiles === 0) {
    return "Each role needs a Briefing sheet (Role_Code, Section, Content) or a zip that includes the candidate Word/PDF. CAT will not guess those sections from a blank file.";
  }
  const fileFlag = assessmentHasFileFlag(buffer, extraPackFiles);
  if (fileFlag.specified && fileFlag.hasFile && extraPackFiles === 0) {
    return "Has_File is Yes on the Roles sheet. Zip the Excel with every file the candidate should open.";
  }
  if (fileFlag.specified && !fileFlag.hasFile && extraPackFiles > 0) {
    return "Has_File is No on the Roles sheet, so upload the Excel only. Extra files in a zip are not given to the candidate.";
  }
  if (assessmentFileLink(buffer) === null) {
    return "File_Link must be a full http or https link to the Word, Excel, or PDF the candidate should open.";
  }
  return null;
}

/** Roles sheet File_Link. Empty means the candidate sees no online file link. null means the value is not a usable link. */
export function assessmentFileLink(buffer: Buffer) {
  const rows = roleLibraryRows(buffer).filter((item) => {
    const code = cell(item.row, "Role_Code", "Track_ID");
    return code && code !== "COMMON";
  });
  const value = rows
    .map((item) => cell(item.row, "File_Link", "File_URL", "Doc_Link", "Online_File"))
    .find(Boolean);
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Roles sheet Has_File. Missing column falls back to extra zip files so older packs still import. */
export function assessmentHasFileFlag(buffer: Buffer, extraPackFiles = 0) {
  const rows = roleLibraryRows(buffer).filter((item) => {
    const code = cell(item.row, "Role_Code", "Track_ID");
    return code && code !== "COMMON";
  });
  const values = rows
    .map((item) => cell(item.row, "Has_File", "Include_Files", "Open_File", "Candidate_Files"))
    .filter(Boolean);
  if (values.length === 0) {
    return { specified: false, hasFile: extraPackFiles > 0 };
  }
  return { specified: true, hasFile: values.some((value) => yes(value)) };
}

function roleLibraryRows(buffer: Buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const rows: { sheet: string; line: number; row: Record<string, unknown> }[] = [];
  for (const name of workbook.SheetNames) {
    const sheetRowsList = jsonSheetRows(workbook.Sheets[name]);
    if (!isRolesSheet(name, sheetRowsList)) continue;
    sheetRowsList.forEach((row, index) => rows.push({ sheet: name, line: index + 2, row }));
  }
  return rows;
}

export function questionnaireTemplateBuffer() {
  const rows = [
    {
      Item_ID: "Q-001",
      Role_Code: "TR-NEW-1",
      Role_Name: "Example Role",
      Level: "Fresher / Junior",
      Module: "ROLE",
      Response_Type: "MCQ",
      Title: "Sample question",
      Question: "Which option is correct?",
      Options: "A. Yes\nB. No",
      Answer_Key: "A",
      Competency: "Accuracy",
      Difficulty: "2",
      Time_Min: "2",
      Test_Min: "60",
      AI_Allowed: "No",
      Search_Allowed: "No",
      Status: "Active",
    },
    {
      Item_ID: "Q-002",
      Role_Code: "TR-NEW-1",
      Role_Name: "Example Role",
      Level: "Fresher / Junior",
      Module: "ROLE",
      Response_Type: "SHORT",
      Title: "Sample written task",
      Question: "Describe the check you would do first.",
      Options: "",
      Answer_Key: "Names the first check and why.",
      Competency: "Problem solving",
      Difficulty: "3",
      Time_Min: "6",
      Test_Min: "60",
      AI_Allowed: "Yes",
      Search_Allowed: "No",
      Status: "Active",
    },
    {
      Item_ID: "Q-003",
      Role_Code: "TR-NEW-1",
      Role_Name: "Example Role",
      Level: "Fresher / Junior",
      Module: "ROLE",
      Response_Type: "MULTI_SELECT",
      Title: "Sample multi-select",
      Question: "Which checks would you run?",
      Options: "A. Count check\nB. Source check\nC. Delete the file",
      Answer_Key: "A,B",
      Competency: "Accuracy",
      Difficulty: "2",
      Time_Min: "3",
      Test_Min: "60",
      AI_Allowed: "No",
      Search_Allowed: "No",
      Status: "Active",
    },
    {
      Item_ID: "Q-004",
      Role_Code: "TR-NEW-1",
      Role_Name: "Example Role",
      Level: "Fresher / Junior",
      Module: "ROLE",
      Response_Type: "CLASSIFICATION",
      Title: "Sample classification",
      Question: "Classify each item.",
      Options: "Categories: CLEAR, UNCLEAR\nA. Bottle, 750 ml\nB. Bottle",
      Answer_Key: "A:CLEAR;B:UNCLEAR",
      Competency: "Judgement",
      Difficulty: "2",
      Time_Min: "4",
      Test_Min: "60",
      AI_Allowed: "No",
      Search_Allowed: "No",
      Status: "Active",
    },
  ];
  const commonRows = [
    {
      Item_ID: "APT-EXAMPLE-1",
      Role_Code: "COMMON",
      Role_Name: "All roles",
      Level: "All",
      Module: "COMMON_APTITUDE",
      Response_Type: "MCQ",
      Title: "Sample aptitude question",
      Question: "A team completes 18 records an hour for 5 hours. How many records?",
      Options: "A. 80\nB. 90\nC. 95\nD. 100",
      Answer_Key: "B",
      Competency: "Numerical reasoning",
      Difficulty: "2",
      Time_Min: "1",
      AI_Allowed: "No",
      Search_Allowed: "No",
      Status: "Active",
    },
    {
      Item_ID: "PS-EXAMPLE-1",
      Role_Code: "COMMON",
      Role_Name: "All roles",
      Level: "All",
      Module: "COMMON_PROBLEM_SOLVING",
      Response_Type: "SHORT",
      Title: "Sample problem-solving scenario",
      Question: "A weekly report shows a number that does not match the source. List the facts, what you do not know, and your first check.",
      Options: "",
      Answer_Key: "Separates facts from assumptions; checks the source before changing anything.",
      Competency: "Problem solving",
      Difficulty: "3",
      Time_Min: "4",
      AI_Allowed: "No",
      Search_Allowed: "No",
      Status: "Active",
    },
  ];
  return questionsWorkbook([
    {
      name: "Rules",
      rows: [
        {
          Paper_Type: "QUESTIONNAIRE",
          What_to_put_in_Excel:
            "COMMON sheet: aptitude and problem solving. Role sheet: role questions (MCQ, short, practical).",
          How_invite_works:
            "Staff pick the role and enter minutes. CAT builds a mix: about 1/4 aptitude, 1/4 problem solving, 1/2 role questions, sized to that time.",
        },
      ],
    },
    {
      name: "Roles",
      rows: [
        {
          Role_Code: "TR-NEW-1",
          Role_Name: "Example Role",
          Level: "Fresher / Junior",
          Test_Min: "60",
          Paper_Type: "QUESTIONNAIRE",
        },
      ],
    },
    { name: "Questions", rows },
    { name: "COMMON", rows: commonRows },
  ]);
}

export function questionTemplateBuffer() {
  return assessmentTemplateBuffer();
}

export function assessmentTemplateBuffer() {
  const tasks = [
    {
      Item_ID: "OM-TASK-1",
      Role_Code: "TR-OM-AI",
      Role_Name: "Operations Manager",
      Level: "Experienced",
      Module: "ROLE",
      Response_Type: "SHORT",
      Title: "Diagnose and calculate",
      Question:
        "Calculate acceptance for A, B and C and check the status note. Calculate baseline capacity against deadlines. State your three immediate priorities. Keep assumptions separate from facts.",
      Options: "",
      Answer_Key: "Uses the given counts; checks the B status note against 500/40; does not invent capacity.",
      Rubric: "Correct arithmetic, hold vs release, clear priorities.",
      Evidence: "Shows working and separates facts from assumptions.",
      Competency: "Accuracy",
      Difficulty: "3",
      Time_Min: "10",
      Test_Min: "40",
      AI_Allowed: "Yes",
      Search_Allowed: "No",
      Is_Gate: "Yes",
      Unlock_After_Min: "",
      Allow_Upload: "No",
      Status: "Active",
    },
    {
      Item_ID: "OM-TASK-2",
      Role_Code: "TR-OM-AI",
      Role_Name: "Operations Manager",
      Level: "Experienced",
      Module: "ROLE",
      Response_Type: "SHORT",
      Title: "Plan the next two days",
      Question:
        "Show staffing, training and any allowance for quality work. State owners, actions, dependencies and what you can or cannot commit to. Include how you would manage C’s new request.",
      Options: "",
      Answer_Key: "Does not assume the B hold is cleared; does not commit C extra fields without clarification.",
      Rubric: "Plan is usable by a team; risks and owners are named.",
      Evidence: "Staffing numbers match the briefing; training time is subtracted.",
      Competency: "Judgement",
      Difficulty: "3",
      Time_Min: "10",
      Test_Min: "40",
      AI_Allowed: "Yes",
      Search_Allowed: "No",
      Is_Gate: "Yes",
      Unlock_After_Min: "",
      Allow_Upload: "No",
      Status: "Active",
    },
    {
      Item_ID: "OM-TASK-3",
      Role_Code: "TR-OM-AI",
      Role_Name: "Operations Manager",
      Level: "Experienced",
      Module: "ROLE",
      Response_Type: "SHORT",
      Title: "AI-assisted workflow",
      Question:
        "Choose reporting, capacity planning, an SOP or a quality checklist. Show a reusable prompt or template, one sample output, and how you checked it. Attach your working sheet or zip if you used one.",
      Options: "",
      Answer_Key: "Prompt is reusable; output is checked; human review is still required.",
      Rubric: "Workflow a team could adopt.",
      Evidence: "Attaches working file or pastes the prompt and one checked output.",
      Competency: "Initiative",
      Difficulty: "3",
      Time_Min: "10",
      Test_Min: "40",
      AI_Allowed: "Yes",
      Search_Allowed: "No",
      Is_Gate: "No",
      Unlock_After_Min: "",
      Allow_Upload: "Yes",
      Status: "Active",
    },
    {
      Item_ID: "OM-TASK-4",
      Role_Code: "TR-OM-AI",
      Role_Name: "Operations Manager",
      Level: "Experienced",
      Module: "ROLE",
      Response_Type: "SHORT",
      Title: "Founder update",
      Question:
        "Write no more than 100 words on risks, actions and any decisions needed. Hypothetical numbers must be labelled as estimates.",
      Options: "",
      Answer_Key: "Short, specific, names decisions that need approval.",
      Rubric: "Clarity and ownership.",
      Evidence: "Stays within length; does not invent cleared holds.",
      Competency: "Communication",
      Difficulty: "2",
      Time_Min: "8",
      Test_Min: "40",
      AI_Allowed: "Yes",
      Search_Allowed: "No",
      Is_Gate: "No",
      Unlock_After_Min: "",
      Allow_Upload: "No",
      Status: "Active",
    },
  ];
  return questionsWorkbook([
    {
      name: "Rules",
      rows: [
        {
          Rule: "What this type of assessment document must contain",
          In_CAT: "Required",
          How: "Do not paste the whole Word file into one cell. 1) Roles row: role, time, Paper_Type ASSESSMENT, Has_File Yes or No. 2) Briefing sheet: one row per section. 3) If the online test needs a Word, Excel, or PDF, put its link in File_Link. If Has_File is Yes, zip the Excel with every file the candidate should open. If neither is set, the candidate sees no file link. 4) Tasks sheet: each ask. Set Allow_Upload Yes only on a task that should receive a file back. Leave it No otherwise. If the assessment gives a blank Excel or Word file, those tasks are done in that given file and upload is not used. 5) Keys only in Answer_Key / Rubric / Evidence.",
        },
        {
          Rule: "What may change from pack to pack",
          In_CAT: "Yes",
          How: "The story, the figures, table vs points, how many tasks, AI yes/no, Allow_Upload, Unlock_After_Min. Do not send real client or employer data. Do not add aptitude MCQs.",
        },
        {
          Rule: "This is a case-study pack, not a fixed table",
          In_CAT: "Yes",
          How: "Do not use a Scenario column on Roles. Put each section on the Briefing sheet (one row: Role_Code, Section, Content). Tables become line-breaks in Content. To keep the original Word layout, zip the Excel with the .docx.",
        },
        {
          Rule: "No aptitude mix",
          In_CAT: "Yes",
          How: "Paper_Type = ASSESSMENT. Module ROLE only.",
        },
        {
          Rule: "Candidate sees only the test",
          In_CAT: "Yes",
          How: "The briefing and tasks show on the invite link. Answer_Key, Rubric and Evidence stay with staff.",
        },
        {
          Rule: "VA compares sample answers, not identical wording",
          In_CAT: "Yes",
          How: "Put sample answers in Answer_Key. Evidence and Rubric say what to look for.",
        },
        {
          Rule: "Advance only at 85/100",
          In_CAT: "Band is 85+ Strong Hire",
          How: "Overall score is out of 100. Reviewer still confirms category minimums and evidence.",
        },
        {
          Rule: "AI during preparation",
          In_CAT: "Yes",
          How: "Set AI_Allowed to Yes on tasks where AI is permitted. Set No where the founder interview or a later lock applies.",
        },
        {
          Rule: "Working document or zip",
          In_CAT: "Yes",
          How: "Put File_Link on the Roles sheet only when the online test needs a Word, Excel, or PDF link. Set Has_File to Yes only when those files are in the zip. The candidate sees a file link only then. Set Allow_Upload to Yes only on a task that should receive a file back. If the assessment gives a blank Excel or Word file, those tasks say to do the work in that given file, and upload is not used. Other assessments show no file option.",
        },
        {
          Rule: "Timed unlock",
          In_CAT: "Yes",
          How: "Set Unlock_After_Min (for example 16) only on tasks that must stay closed at the start.",
        },
      ],
    },
    {
      name: "Roles",
      rows: [
        {
          Role_Code: "TR-OM-AI",
          Role_Name: "Operations Manager",
          Level: "Experienced",
          Test_Min: "40",
          Paper_Type: "ASSESSMENT",
          Has_File: "No",
          File_Link: "",
        },
      ],
    },
    {
      name: "Briefing",
      rows: [
        {
          Role_Code: "TR-OM-AI",
          Section: "Purpose",
          Content:
            "Use AI to review a fictional delivery situation and prepare a practical recovery plan. No coding, paid tools or slides. All figures are fictional. Do not use real employer or client data.",
        },
        {
          Role_Code: "TR-OM-AI",
          Section: "Situation",
          Content:
            "Start of Day 1. You manage 20 delivery employees across three projects, 6 productive hours each. Remaining items are new work. Change this story and the numbers for each hire.",
        },
        {
          Role_Code: "TR-OM-AI",
          Section: "Data (points — you may use a table instead)",
          Content:
            "Project A Image labelling — 6 staff — 900 remaining — deadline end of Day 1 — 20 accepted per person hour\nProject B Text review — 8 staff — 600 remaining — deadline end of Day 2 — 10 per person hour\nProject C Metadata checks — 6 staff — 400 remaining — deadline end of Day 2 — 10 per person hour",
        },
        {
          Role_Code: "TR-OM-AI",
          Section: "Yesterday’s quality",
          Content: "A 800 reviewed / 40 rejected / at least 95%\nB 500 / 40 / at least 98%\nC 400 / 4 / at least 99%",
        },
        {
          Role_Code: "TR-OM-AI",
          Section: "Operating rules",
          Content:
            "Only two C employees can transfer to A; training takes 1 hour each on Day 1. No overtime or hiring. Quality has B on hold. C asked for two extra metadata fields without definitions. AI may help planning; it cannot replace human review.",
        },
      ],
    },
    { name: "Tasks", rows: tasks },
  ]);
}

export async function importQuestionSheet(
  prisma: PrismaClient,
  buffer: Buffer,
  mode: ImportMode = "add",
  targetRoleCode = "",
  publishTrackPaper = true,
): Promise<QuestionSheetResult> {
  const rows = sheetRows(buffer);
  const roleRows = roleLibraryRows(buffer);
  const result: QuestionSheetResult = {
    roles: 0,
    created: 0,
    updated: 0,
    retired: 0,
    replaceSkipped: false,
    sections: [],
    errors: [],
    roleCodes: [],
    importedSourceIds: [],
  };
  if (rows.length === 0 && roleRows.length === 0) {
    result.errors.push("The file has no Roles sheet and no task rows.");
    return result;
  }

  const tracks = new Map<string, string>();
  const trackNames = new Map<string, string>();
  const trackDurations = new Map<string, number>();
  const sections = new Map<string, { module: string; trackId: string | null; sourceIds: string[] }>();
  let seenRole = 0;
  const target = targetRoleCode.trim();
  if (target) {
    const existing = await prisma.assessmentTrack.findUnique({ where: { code: target } });
    if (!existing || existing.status !== "ACTIVE") {
      result.errors.push(`Choose an existing role before adding this paper.`);
      return result;
    }
    tracks.set(target, existing.id);
    trackNames.set(existing.id, `${existing.roleName} — ${existing.level}`);
  }

  for (const { sheet, line: sheetLine, row } of roleRows) {
    const line = `${sheet} row ${sheetLine}`;
    const sheetCode = cell(row, "Role_Code", "Track_ID");
    const roleName = cell(row, "Role_Name", "Role");
    const level = cell(row, "Level");
    const testMin = parseTestMinutes(cell(row, "Test_Min", "Paper_Min", "Duration_Min"));
    const scenario = cell(row, "Scenario", "Briefing", "Situation", "Instructions");
    if (!sheetCode || sheetCode === "COMMON") continue;
    if (!roleName || !level) {
      result.errors.push(`${line}: Role_Name and Level are required on the Roles sheet.`);
      continue;
    }
    const matched = target
      ? await prisma.assessmentTrack.findUnique({ where: { code: target } })
      : (await prisma.assessmentTrack.findUnique({ where: { code: sheetCode } })) ??
        (await findActiveRoleByNameLevel(prisma, roleName, level));
    if (!target && !matched && isPlaceholderRoleCode(sheetCode)) {
      result.errors.push(`${line}: replace Role_Code ${sheetCode} with the role code before uploading.`);
      continue;
    }
    const roleCode = matched?.code ?? (target || sheetCode);
    const existing = matched ?? (await prisma.assessmentTrack.findUnique({ where: { code: roleCode } }));
    if (existing) {
      await prisma.assessmentTrack.update({
        where: { id: existing.id },
        data: target
          ? { paperKind: "ASSESSMENT", status: "ACTIVE" }
          : {
              roleName,
              level,
              ...(testMin ? { durationMin: testMin } : {}),
              paperKind: "ASSESSMENT",
              ...(scenario ? { parentProfile: scenario } : {}),
              status: "ACTIVE",
            },
      });
      tracks.set(roleCode, existing.id);
      tracks.set(sheetCode, existing.id);
      trackNames.set(
        existing.id,
        target ? `${existing.roleName} — ${existing.level}` : `${roleName} — ${level}`,
      );
      if (testMin && !target) trackDurations.set(existing.id, testMin);
    } else {
      const created = await prisma.assessmentTrack.create({
        data: {
          code: roleCode,
          roleName,
          level,
          status: "ACTIVE",
          durationMin: testMin ?? 60,
          paperKind: "ASSESSMENT",
          parentProfile: scenario,
        },
      });
      tracks.set(roleCode, created.id);
      tracks.set(sheetCode, created.id);
      trackNames.set(created.id, `${roleName} — ${level}`);
      if (testMin) trackDurations.set(created.id, testMin);
      seenRole += 1;
    }
  }

  for (const { sheet, line: sheetLine, row } of rows) {
    const line = `${sheet} row ${sheetLine}`;
    const moduleName = cell(row, "Module") || "ROLE";
    const sheetCode = cell(row, "Role_Code", "Track_ID") || target;
    const roleName = cell(row, "Role_Name", "Role");
    const level = cell(row, "Level");
    const matchedRole = target
      ? await prisma.assessmentTrack.findUnique({ where: { code: target } })
      : (await prisma.assessmentTrack.findUnique({ where: { code: sheetCode } })) ??
        (roleName && level ? await findActiveRoleByNameLevel(prisma, roleName, level) : null);
    const roleCode = matchedRole?.code ?? (target || sheetCode);
    const title = cell(row, "Title");
    const prompt = cell(row, "Question", "Prompt");
    const testMin = parseTestMinutes(cell(row, "Test_Min", "Paper_Min", "Duration_Min"));
    if (!roleCode || !title || !prompt) {
      result.errors.push(`${line}: Role_Code, Title, and Question are required.`);
      continue;
    }
    if (!MODULES.has(moduleName)) {
      result.errors.push(`${line}: Module must be ROLE. Shared aptitude rows are not used in this design.`);
      continue;
    }

    let trackId = moduleName === "ROLE" ? (tracks.get(roleCode) ?? null) : null;
    if (moduleName === "ROLE" && !trackId) {
      const existing = await prisma.assessmentTrack.findUnique({ where: { code: roleCode } });
      if (existing) {
        trackId = existing.id;
        if (!target && (roleName || level || testMin)) {
          await prisma.assessmentTrack.update({
            where: { id: existing.id },
            data: {
              roleName: roleName || existing.roleName,
              level: level || existing.level,
              ...(testMin ? { durationMin: testMin } : {}),
              status: "ACTIVE",
            },
          });
        }
      } else if (roleName && level && !isPlaceholderRoleCode(roleCode)) {
        const sameRole = await findActiveRoleByNameLevel(prisma, roleName, level);
        if (sameRole) {
          trackId = sameRole.id;
        } else {
          const created = await prisma.assessmentTrack.create({
            data: {
              code: roleCode,
              roleName,
              level,
              status: "ACTIVE",
              durationMin: testMin ?? 60,
            },
          });
          trackId = created.id;
          seenRole += 1;
        }
      } else {
        result.errors.push(`${line}: unknown role ${roleCode}. Add Role_Name and Level on that row.`);
        continue;
      }
      tracks.set(roleCode, trackId);
      const track = await prisma.assessmentTrack.findUnique({ where: { id: trackId } });
      trackNames.set(trackId, track ? `${track.roleName} — ${track.level}` : roleCode);
    }

    if (moduleName === "ROLE" && testMin && !target && tracks.get(roleCode)) {
      trackDurations.set(tracks.get(roleCode)!, testMin);
    }

    const requestedType =
      RESPONSE_ALIASES[cell(row, "Response_Type")] ??
      (cell(row, "Response_Type") || "MCQ");
    const optionsRaw = cell(row, "Options");
    const choices = parseChoices(optionsRaw);
    const responseType = RESPONSE_TYPES.has(requestedType)
      ? choices.length >= 2 && requestedType === "SHORT"
        ? "MCQ"
        : requestedType
      : choices.length >= 2
        ? "MCQ"
        : "SHORT";
    const sourceId = cell(row, "Item_ID") || `${roleCode}-${sheet}-${sheetLine}`;
    const sectionKey = moduleName === "ROLE" ? `ROLE:${trackId}` : moduleName;
    const section = sections.get(sectionKey) ?? { module: moduleName, trackId, sourceIds: [] };
    section.sourceIds.push(sourceId);
    sections.set(sectionKey, section);
    const current = await prisma.bankItem.findUnique({ where: { sourceId } });
    const data = {
      module: moduleName,
      ...(moduleName === "ROLE" && trackId
        ? { track: { connect: { id: trackId } } }
        : current
          ? { track: { disconnect: true } }
          : {}),
      responseType,
      title,
      prompt,
      optionsJson: optionsJsonFor(responseType, optionsRaw, choices),
      answerKey: cell(row, "Answer_Key"),
      rubric: cell(row, "Rubric"),
      evidence: cell(row, "Evidence", "Evidence_Notes", "Observable_Evidence"),
      competency: cell(row, "Competency"),
      difficulty: cell(row, "Difficulty"),
      timeLimitMin: Number(cell(row, "Time_Min")) || (responseType === "PRACTICAL" ? 8 : 2),
      aiAllowed: moduleName === "ROLE" ? yes(cell(row, "AI_Allowed")) : false,
      searchAllowed: moduleName === "ROLE" ? yes(cell(row, "Search_Allowed")) : false,
      isGate: yes(cell(row, "Is_Gate", "Gate")),
      unlockAfterMin: (() => {
        const value = Number(cell(row, "Unlock_After_Min", "Unlock_Min"));
        return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
      })(),
      allowUpload: yes(cell(row, "Allow_Upload", "Upload", "Allow_Zip")),
      status: cell(row, "Status").toLowerCase() === "retired" ? "RETIRED" : "APPROVED",
      bank: "UPLOAD",
    };
    if (current) {
      await prisma.bankItem.update({ where: { sourceId }, data });
      result.updated += 1;
    } else {
      await prisma.bankItem.create({ data: { sourceId, ...data } });
      result.created += 1;
    }
  }

  for (const [trackId, durationMin] of trackDurations) {
    await prisma.assessmentTrack.update({
      where: { id: trackId },
      data: { durationMin },
    });
  }

  const briefingByCode = new Map<string, string[]>();
  for (const { row } of briefingSheetRows(buffer)) {
    const sheetCode = cell(row, "Role_Code", "Track_ID") || target;
    const section = cell(row, "Section", "Heading");
    const content = cell(row, "Content", "Text", "Body", "Scenario");
    if (!sheetCode || (!section && !content)) continue;
    const code = target || sheetCode;
    if (!tracks.has(code)) continue;
    const lines = briefingByCode.get(code) ?? [];
    if (section) lines.push(section);
    if (content) lines.push(content, "");
    briefingByCode.set(code, lines);
  }
  for (const [code, lines] of briefingByCode) {
    const trackId = tracks.get(code);
    const text = lines.join("\n").trim();
    if (!trackId || !text || target) continue;
    await prisma.assessmentTrack.update({
      where: { id: trackId },
      data: { parentProfile: text },
    });
  }

  result.sections = [...sections.values()].map(
    (section) => trackNames.get(section.trackId ?? "") ?? "Role",
  );

  if (mode === "replace") {
    const importedIds = [...sections.values()].flatMap((section) => section.sourceIds);
    if (importedIds.length === 0) {
      result.replaceSkipped = true;
    } else if (target) {
      const trackId = tracks.get(target);
      const removed = await prisma.bankItem.deleteMany({
        where: { trackId, sourceId: { notIn: importedIds } },
      });
      result.retired = removed.count;
    } else {
      const removed = await prisma.bankItem.deleteMany({
        where: { sourceId: { notIn: importedIds } },
      });
      result.retired = removed.count;
      const keepCodes = [...tracks.keys()];
      if (keepCodes.length === 0) {
        await prisma.assessmentTrack.deleteMany();
      } else {
        await prisma.assessmentTrack.deleteMany({
          where: { code: { notIn: keepCodes } },
        });
        await prisma.assessmentTrack.updateMany({
          where: { code: { in: keepCodes } },
          data: { status: "ACTIVE" },
        });
      }
    }
  }

  result.roles = seenRole;
  result.roleCodes = [
    ...new Set(
      [...tracks.keys()].filter((code) => !isPlaceholderRoleCode(code)),
    ),
  ];
  result.importedSourceIds = [...new Set([...sections.values()].flatMap((section) => section.sourceIds))];

  const importedCodes = [...tracks.keys()];
  if (publishTrackPaper && importedCodes.length > 0) {
    for (const code of importedCodes) {
      await publishTrackAssessmentPaper(prisma, code);
    }
  }

  return result;
}

export function optionsJsonFor(
  responseType: string,
  raw: string,
  choices: ReturnType<typeof parseChoices>,
) {
  if (responseType === "CLASSIFICATION") {
    const categoriesMatch = raw.match(/Categories?\s*:\s*(.+)/i);
    const categories = categoriesMatch
      ? categoriesMatch[1]
          .split(/[|,]/)
          .map((part) => part.trim())
          .filter(Boolean)
      : ["CLEAR", "UNCLEAR"];
    return JSON.stringify({ items: choices, categories });
  }
  if (responseType === "MATCHING") {
    const leftBlock = raw.match(/Left\s*:\s*([\s\S]*?)(?:Right\s*:|$)/i)?.[1] ?? "";
    const rightBlock = raw.match(/Right\s*:\s*([\s\S]*)$/i)?.[1] ?? "";
    const left = parseChoices(leftBlock);
    const right = parseChoices(rightBlock);
    if (left.length > 0 && right.length > 0) {
      return JSON.stringify({ left, right });
    }
    const midpoint = Math.ceil(choices.length / 2);
    return JSON.stringify({
      left: choices.slice(0, midpoint),
      right: choices.slice(midpoint),
    });
  }
  return JSON.stringify(choices);
}

export function optionsText(optionsJson: string) {
  try {
    const parsed = JSON.parse(optionsJson) as
      | { id?: string; label?: string }[]
      | { items?: { id: string; label: string }[]; categories?: string[] }
      | { left?: { id: string; label: string }[]; right?: { id: string; label: string }[] };
    if (Array.isArray(parsed)) {
      return parsed
        .filter((choice) => choice.id && choice.label)
        .map((choice) => `${choice.id}. ${choice.label}`)
        .join("\n");
    }
    if ("categories" in parsed) {
      const items = (parsed.items ?? [])
        .map((choice) => `${choice.id}. ${choice.label}`)
        .join("\n");
      return `Categories: ${(parsed.categories ?? []).join(", ")}\n${items}`.trim();
    }
    if ("left" in parsed || "right" in parsed) {
      const left = (parsed.left ?? [])
        .map((choice) => `${choice.id}. ${choice.label}`)
        .join("\n");
      const right = (parsed.right ?? [])
        .map((choice) => `${choice.id}. ${choice.label}`)
        .join("\n");
      return `Left:\n${left}\nRight:\n${right}`.trim();
    }
    return "";
  } catch {
    return "";
  }
}

type BankRow = Awaited<ReturnType<PrismaClient["bankItem"]["findMany"]>>[number];

export async function roleQuestionsBuffer(prisma: PrismaClient, roleCode: string) {
  if (roleCode === "ALL") return libraryBuffer(prisma);
  if (roleCode === "COMMON") return null;
  const track = await prisma.assessmentTrack.findUnique({
    where: { code: roleCode },
    include: { items: { where: { module: "ROLE" }, orderBy: { sourceId: "asc" } } },
  });
  if (!track) return null;
  return questionsWorkbook([
    {
      name: "Roles",
      rows: [
        {
          Role_Code: track.code,
          Role_Name: track.roleName,
          Level: track.level,
          Test_Min: track.durationMin,
          Paper_Type: "ASSESSMENT",
          Has_File: track.briefingFile.trim() ? "Yes" : "No",
          Scenario: track.parentProfile ?? "",
        },
      ],
    },
    { name: "Tasks", rows: questionRows(track.items, track) },
  ]);
}

async function libraryBuffer(prisma: PrismaClient) {
  const tracks = await prisma.assessmentTrack.findMany({
    where: { status: "ACTIVE" },
    orderBy: { code: "asc" },
    include: { items: { where: { status: "APPROVED", module: "ROLE" }, orderBy: { sourceId: "asc" } } },
  });
  const used = new Set<string>(["Roles", "Rules"]);
  return questionsWorkbook([
    {
      name: "Rules",
      rows: [
        {
          Paper_Type: "ASSESSMENT",
          What_to_put_in_Excel:
            "Roles, Briefing, and Tasks. Module ROLE only. Zip the Excel with any candidate files.",
          How_invite_works:
            "Staff pick the role, select the assessment, and enter minutes. CAT sends practical tasks for that role.",
        },
      ],
    },
    {
      name: "Roles",
      rows: tracks.map((track) => ({
        Role_Code: track.code,
        Role_Name: track.roleName,
        Level: track.level,
        Test_Min: track.durationMin,
        Paper_Type: "ASSESSMENT",
        Has_File: track.briefingFile.trim() ? "Yes" : "No",
        Scenario: track.parentProfile ?? "",
      })),
    },
    ...tracks.map((track) => ({
      name: uniqueSheetName(`${track.roleName} ${track.level}`, used),
      rows: questionRows(track.items, track),
    })),
  ]);
}

function uniqueSheetName(label: string, used: Set<string>) {
  const base = label.replace(/[\\/?*[\]:]/g, "-").trim().slice(0, 31) || "Role";
  let name = base;
  let n = 2;
  while (used.has(name)) {
    const suffix = ` ${n}`;
    name = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    n += 1;
  }
  used.add(name);
  return name;
}

function questionsWorkbook(sheets: { name: string; rows: Record<string, unknown>[] }[]) {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const table =
      sheet.rows.length > 0
        ? XLSX.utils.json_to_sheet(sheet.rows)
        : XLSX.utils.aoa_to_sheet([
            sheet.name === "Roles"
              ? ["Role_Code", "Role_Name", "Level", "Test_Min", "Paper_Type", "Scenario"]
              : sheet.name === "Rules"
                ? ["Paper_Type", "What_to_put_in_Excel", "How_invite_works"]
              : sheet.name === "Briefing"
                ? ["Role_Code", "Section", "Content"]
              : sheet.name === "COMMON"
                ? [
                    "Item_ID",
                    "Role_Code",
                    "Role_Name",
                    "Level",
                    "Module",
                    "Response_Type",
                    "Title",
                    "Question",
                    "Options",
                    "Answer_Key",
                    "Rubric",
                    "Evidence",
                    "Competency",
                    "Difficulty",
                    "Time_Min",
                    "AI_Allowed",
                    "Search_Allowed",
                    "Status",
                  ]
                : [
                    "Item_ID",
                    "Role_Code",
                    "Role_Name",
                    "Level",
                    "Module",
                    "Response_Type",
                    "Title",
                    "Question",
                    "Options",
                    "Answer_Key",
                    "Rubric",
                    "Evidence",
                    "Competency",
                    "Difficulty",
                    "Time_Min",
                    "Test_Min",
                    "AI_Allowed",
                    "Search_Allowed",
                    "Is_Gate",
                    "Unlock_After_Min",
                    "Allow_Upload",
                    "Status",
                  ],
          ]);
    XLSX.utils.book_append_sheet(workbook, table, sheet.name.slice(0, 31));
  }
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function questionRows(
  items: BankRow[],
  track: { code: string; roleName: string; level: string; durationMin?: number },
) {
  return items.map((item) => {
    const row: Record<string, unknown> = {
      Item_ID: item.sourceId,
      Role_Code: track.code,
      Role_Name: track.roleName,
      Level: track.level,
      Module: item.module,
      Response_Type: item.responseType,
      Title: item.title,
      Question: item.prompt,
      Options: optionsText(item.optionsJson),
      Answer_Key: item.answerKey,
      Rubric: item.rubric,
      Evidence: item.evidence,
      Competency: item.competency,
      Is_Gate: item.isGate ? "Yes" : "No",
      Unlock_After_Min: item.unlockAfterMin ?? "",
      Allow_Upload: item.allowUpload ? "Yes" : "No",
      Difficulty: item.difficulty,
      Time_Min: item.timeLimitMin ?? "",
      AI_Allowed: item.aiAllowed ? "Yes" : "No",
      Search_Allowed: item.searchAllowed ? "Yes" : "No",
      Status: item.status === "RETIRED" ? "Retired" : "Active",
    };
    row.Test_Min = track.durationMin ?? 60;
    return row;
  });
}
