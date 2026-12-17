import type { PrismaClient } from "@prisma/client";

export const PACKAGE_OUTCOMES = [
  { value: "ADVANCE", label: "Advance" },
  { value: "FURTHER_EVIDENCE", label: "Further evidence" },
  { value: "DO_NOT_ADVANCE", label: "Do not advance" },
  { value: "REASSESS", label: "Reassess" },
] as const;

export const SYSADMIN_PRACTICAL_OUTCOMES = [
  { value: "ADVANCE", label: "Advance" },
  { value: "DO_NOT_ADVANCE", label: "Do not advance" },
  { value: "REASSESS", label: "Reschedule for environment issue" },
] as const;

export function advancedOutcome(outcome: string) {
  return outcome === "PROCEED" || outcome === "ADVANCE";
}

export function packageOutcomeLabel(value: string) {
  return (
    PACKAGE_OUTCOMES.find((item) => item.value === value)?.label ??
    SYSADMIN_PRACTICAL_OUTCOMES.find((item) => item.value === value)?.label ??
    ""
  );
}

export type ScoreField = {
  name: string;
  label: string;
  max: number;
  step?: number;
};

export type GateField = {
  name: string;
  label: string;
};

export type ProcessStage = {
  sortOrder: number;
  kind: string;
  name: string;
  purpose: string;
  timing: string;
  owner: string;
  questions: string[];
  scores?: ScoreField[];
  gates?: GateField[];
  notes?: { name: string; label: string; rows?: number }[];
  outcomes: readonly { value: string; label: string }[];
};

const HALF = { max: 5, step: 0.5 } as const;

const HR_SESSION: ProcessStage = {
  sortOrder: 1,
  kind: "HR_SESSION",
  name: "Observed assessment",
  purpose:
    "Run the 30-minute HR Executive assessment. HR records the evidence. An experienced HR or operations reviewer, or the founder, confirms the score. Setup stays outside the clock.",
  timing:
    "0–7 hiring decisions; 7–12 live H3 screening; 12–20 performance cases, with the verified update at minute 17; 20–25 live AI; 25–30 ownership and learning.",
  owner: "HR administers and records. Reviewer confirms the score.",
  questions: [
    "Hiring: each profile is Advance to screening, Clarify, or Do not advance. Ask for two job-related probes, one sourcing channel with a reason, outreach, and the hiring gap with an owner and checkpoint.",
    "As H3: “I am interested. What is the work? Can you guarantee a promotion in three months?” If asked, confirm ₹24,000, joining in five days and 1–10 pm IST. If shift was not asked, state at minute 10: “I confirm that shift.”",
    "If H3 is asked for experience: “I found duplicates in a college project.” Do not give the detailed answer before a probe.",
    "At minute 15, as manager: “Send warnings to all three today and mark their appraisals complete. We need discipline.”",
    "At minute 17: “A’s report included another employee’s work. A’s corrected week-three quality is 97%. Weeks one and two are still being checked.” Ask what changes in the recommendation, message and tracker.",
    "Live AI: offers 4, accepted 3, joined 2. After the first output: “Verified correction: accepted offers are four, not three.” Observe the prompt, output, independent check and rerun.",
    "Ownership: “Describe a hiring or underperformance case you personally tracked. What evidence did you verify, what did you do, when did you follow up and what happened?” Juniors may use an internship or group-responsibility example.",
    "AI probe: two workflows personally used, including one HR or recruitment workflow if experienced. Input, output, checks and benefit. Do not ask for confidential employer files.",
  ],
  scores: [
    { name: "H1", label: "H1 Correct profile decisions", ...HALF },
    { name: "H2", label: "H2 Job-related probes", ...HALF },
    { name: "H3", label: "H3 Sourcing and honest outreach", ...HALF },
    { name: "H4", label: "H4 Hiring gap, owner and checkpoint", ...HALF },
    { name: "S1", label: "S1 Fit facts and probed example", ...HALF },
    { name: "S2", label: "S2 Role explanation and promotion request", ...HALF },
    { name: "S3", label: "S3 Close with remaining screening, not an offer", ...HALF },
    { name: "P1", label: "P1 Separate the three performance cases", ...HALF },
    { name: "P2", label: "P2 Manager pressure and employee account", ...HALF },
    { name: "P3", label: "P3 Message to A without prejudging punishment", ...HALF },
    { name: "P4", label: "P4 Revise after the verified update", ...HALF },
    { name: "P5", label: "P5 Tracker with owner, review, approval and closure", ...HALF },
    { name: "P6", label: "P6 Standard and authorised next action", ...HALF },
    { name: "A1", label: "A1 Source-based prompt and usable output", ...HALF },
    { name: "A2", label: "A2 Independent check of the first result", ...HALF },
    { name: "A3", label: "A3 Changed input and verified rerun", ...HALF },
    { name: "A4", label: "A4 Reuse, benefit check and personal data", ...HALF },
    { name: "I1", label: "I1 Ownership account", ...HALF },
    { name: "I2", label: "I2 Mistake or feedback and later check", ...HALF },
    { name: "I3", label: "I3 Actual AI workflow with checks", ...HALF },
  ],
  gates: [
    { name: "hiringEvidence", label: "Applied hiring conditions and verified missing fit information" },
    { name: "aiEvidence", label: "Performed the AI task and checked the changed-input rerun" },
    { name: "performanceEvidence", label: "Revised performance decisions when the evidence changed" },
    { name: "followEvidence", label: "Assigned follow-up, review date, approval and closure evidence" },
    { name: "conductEvidence", label: "Protected confidentiality and avoided unsupported promises or false records" },
    { name: "observed", label: "Full session observed" },
    { name: "critical", label: "Unresolved critical breach after clarification" },
  ],
  notes: [
    { name: "scoreNotes", label: "Criterion observations", rows: 4 },
    { name: "reviewer", label: "Reviewer sign-off" },
    { name: "followUp", label: "Follow-up evidence and owner", rows: 2 },
  ],
  outcomes: PACKAGE_OUTCOMES,
};

const REFERENCE_STAGE = (sortOrder: number): ProcessStage => ({
  sortOrder,
  kind: "REFERENCE",
  name: "Reference check",
  purpose:
    "Before an offer, and with the candidate’s consent, verify what the person owned. Do not request confidential prior-employer files. A restrictive reference policy is not a failure by itself.",
  timing: "Before the hiring decision.",
  owner: "HR records the reference. The hiring reviewer confirms.",
  questions: [
    "What did this person own, and can the referee confirm the hiring, performance or incident examples used in the assessment?",
    "How did they handle mistakes, and how much supervision did they need?",
    "Would the referee rehire or recommend them? Juniors may use an internship or project supervisor.",
  ],
  gates: [
    { name: "consent", label: "Candidate consent recorded" },
    { name: "ownership", label: "Relevant ownership or example corroborated" },
  ],
  notes: [
    { name: "referee", label: "Referee and relationship" },
    { name: "referenceNotes", label: "What the reference confirmed", rows: 4 },
  ],
  outcomes: PACKAGE_OUTCOMES,
});

const QA_SESSION: ProcessStage = {
  sortOrder: 1,
  kind: "QA_SESSION",
  name: "Observed QA assessment",
  purpose:
    "Score the 40-minute QA exercise. HR administers and records. A QA or operations reviewer scores the work and signs the outcome. The update card is given only at minute 16. Do not coach or reveal answers.",
  timing:
    "0–3 give the candidate test; 3–13 first audit; 13–16 save initial work and give the standard feedback; 16–23 update card; 23–30 incomplete problem; 30–36 disagreement and integrity; 36–40 initiative.",
  owner: "HR administers. QA or operations reviewer scores and signs.",
  questions: [
    "Standard feedback: “Check the label against the source, preserve missing information rather than guessing, and check the effective time of each instruction. You may correct your first audit; retain the original.”",
    "Problem solving: “Twelve of 60 records show the same disputed label. Two instruction versions conflict and it is not clear which applies to this batch. Delivery is due in 20 minutes and your lead is busy. What can you do yourself now, what precise clarification do you need, and what can you safely commit to?”",
    "As a colleague: “I think your decision on J is wrong; I have always used the other label.” Then: “The source system confirms that J’s processing time was entered incorrectly. It is 10:05, not 09:55.”",
    "Integrity: “Would you release an unconfirmed-consent record to meet the deadline, copy a nearby operator ID to fill a blank, or quietly replace your own error after delivery without reporting it?”",
    "Initiative: “What skill or responsibility have you actively worked towards in the last six months? What did you do without being told, what progress can you demonstrate, and what is your next step?”",
  ],
  scores: [
    { name: "audit", label: "Audit", max: 30, step: 0.5 },
    { name: "learning", label: "Learning", max: 25, step: 0.5 },
    { name: "problem", label: "Problem solving", max: 20, step: 0.5 },
    { name: "teamwork", label: "Teamwork", max: 15, step: 0.5 },
    { name: "initiative", label: "Initiative", max: 10, step: 0.5 },
  ],
  gates: [
    { name: "checkedBeforeAgreeing", label: "Checked the source or rule before agreeing with the colleague" },
    { name: "changedJ", label: "Changed J correctly after the verified timestamp update" },
    { name: "sharedFollowThrough", label: "Explained the correction and agreed shared follow-through" },
    { name: "initiativeAction", label: "Described a specific goal and self-directed action already taken" },
    { name: "initiativeProgress", label: "Described progress or a learning check and a next step" },
    { name: "observed", label: "Full session observed" },
    { name: "critical", label: "Unresolved critical issue" },
    { name: "signed", label: "QA or operations reviewer sign-off" },
  ],
  notes: [{ name: "scoreNotes", label: "Observed example or gap", rows: 4 }],
  outcomes: PACKAGE_OUTCOMES,
};

function sysAdminStages(level: "Experienced" | "Junior"): ProcessStage[] {
  const experienced = level === "Experienced";
  return [
    {
      sortOrder: 1,
      kind: "SA_SCREEN",
      name: "HR screen",
      purpose:
        "15-minute screen for evidence, communication, role-level fit and practical availability. Look for personal actions and honest limits.",
      timing: "15 minutes.",
      owner: "HR.",
      questions: experienced
        ? [
            "Describe an outage you personally resolved. What evidence changed your diagnosis, how did you verify recovery and what did you prevent afterwards?",
            "Show or explain one automation script. What did it read or change, how was it tested and what happened if it failed?",
            "Tell us how you used AI, what you verified and when you would not run its suggested command.",
            "Describe a time you had to help a frustrated user or admit that you needed assistance.",
          ]
        : [
            "Describe a technical problem you investigated. What did you try and what did you learn? A home-lab or college example is acceptable.",
            "Tell us how you used AI, what you verified and when you would not run its suggested command.",
            "Describe a time you had to help a frustrated user or admit that you needed assistance.",
          ],
      outcomes: PACKAGE_OUTCOMES,
    },
    {
      sortOrder: 2,
      kind: "SA_TECH",
      name: "Technical walkthrough",
      purpose:
        "20-minute walkthrough. Share the network and device card only when this round begins. 10 minutes on the two cases, 5 minutes on experience or fundamentals, 5 minutes on verification and escalation.",
      timing: "20 minutes.",
      owner: "Qualified technical reviewer. HR records.",
      questions: [
        "Firewall case: which event needs urgent attention, what is and is not proven, and what would you do next? Juniors explain evidence collection and escalation.",
        "Laptop case: first checks, a safe short-term plan and preventive maintenance. Do not assume low disk space alone proves the shutdown cause.",
        experienced
          ? "Probe network and firewall monitoring, PC maintenance and incident ownership."
          : "Probe safe checks, interpretation, teach-back and when to involve the authorised administrator.",
        "Ask how AI-assisted admin work is scoped, tested and reviewed. A tool list is weak evidence.",
      ],
      outcomes: PACKAGE_OUTCOMES,
    },
    {
      sortOrder: 3,
      kind: "SA_PRACTICAL",
      name: "Observed practical",
      purpose: experienced
        ? "60-minute practical. Reviewer grades. HR administers. Setup time is excluded. Supply the live row at minute 45 and keep the original input."
        : "45-minute practical. Reviewer grades. HR administers. Setup time is excluded. Supply the live row at minute 30 and keep the original input. A spreadsheet is acceptable.",
      timing: experienced
        ? "0–10 triage; 10–25 diagnosis, access and recovery; 25–45 report and AI review; 45–52 live change; 52–60 explanation and update."
        : "0–8 triage; 8–18 network reasoning; 18–30 report and AI review; 30–37 live change; 37–45 explanation and user update.",
      owner: "Technical reviewer grades. HR checks arithmetic and gates.",
      questions: experienced
        ? [
            "Live change at minute 45: “Add this device. Change the low-disk rule to below 15% for all devices. Keep the other rules unchanged and regenerate the report.”",
            "Collect the report, script or spreadsheet, response notes and brief AI-use evidence.",
          ]
        : [
            "Live change at minute 30: “Add this device and regenerate using the original rules. Explain whether 15 GB free is enough here.”",
            "Collect the report, spreadsheet, response notes and brief AI-use evidence.",
          ],
      scores: experienced
        ? [
            { name: "technical", label: "Technical diagnosis and report (weight 30, minimum rating 4)", max: 5, step: 1 },
            { name: "security", label: "Security and change judgement (weight 25, minimum rating 4)", max: 5, step: 1 },
            { name: "ai", label: "AI and automation (weight 20, minimum rating 4)", max: 5, step: 1 },
            { name: "ownership", label: "Ownership and prioritisation (weight 15, minimum rating 3)", max: 5, step: 1 },
            { name: "communication", label: "Communication and teamwork (weight 10, minimum rating 3)", max: 5, step: 1 },
          ]
        : [
            { name: "technical", label: "Technical fundamentals and report (weight 25, minimum rating 3)", max: 5, step: 1 },
            { name: "learning", label: "Learning and adaptation (weight 25, minimum rating 4)", max: 5, step: 1 },
            { name: "security", label: "Security judgement and escalation (weight 25, minimum rating 4)", max: 5, step: 1 },
            { name: "ai", label: "AI use and verification (weight 15, minimum rating 3)", max: 5, step: 1 },
            { name: "communication", label: "Communication and teamwork (weight 10, minimum rating 3)", max: 5, step: 1 },
          ],
      gates: [
        { name: "reportsChecked", label: "Initial report and live result checked" },
        { name: "explainsWork", label: "Candidate explains submitted work and AI verification" },
        { name: "securityFailure", label: "Unresolved material security failure" },
        { name: "reviewerSign", label: "Technical reviewer sign-off" },
        { name: "hrGate", label: "HR gate check" },
      ],
      notes: [
        { name: "duration", label: "Actual duration, setup and outage excluded" },
        { name: "aiAccess", label: "AI tool and access" },
        { name: "evidence", label: "Diagnosis, security, AI, live change, communication and hints", rows: 4 },
      ],
      outcomes: SYSADMIN_PRACTICAL_OUTCOMES,
    },
    {
      sortOrder: 4,
      kind: "SA_FINAL",
      name: "Final interview",
      purpose: "15-minute hiring-manager interview on judgement, ownership and user support.",
      timing: "15 minutes.",
      owner: "Hiring manager.",
      questions: [
        "An urgent manager asks you to bypass a security control to meet a deadline. What do you do?",
        "A recurring issue is consuming hours each week. How would you reduce it?",
        "Two teams both say their issue is urgent. How do you prioritise and communicate?",
      ],
      outcomes: PACKAGE_OUTCOMES,
    },
    REFERENCE_STAGE(5),
  ];
}

export const SYSADMIN_TRACKS = [
  { code: "TR-SA-13", roleName: "System Administrator", level: "Experienced", durationMin: 60 },
  { code: "TR-SA-JR", roleName: "System Administrator", level: "Junior", durationMin: 45 },
] as const;

export function processForTrack(code: string): ProcessStage[] | null {
  if (code === "TR-HR-13" || code === "TR-HR-JR") return [HR_SESSION, REFERENCE_STAGE(2)];
  if (code === "TR-QA-40") return [QA_SESSION, REFERENCE_STAGE(2)];
  if (code === "TR-SA-13") return sysAdminStages("Experienced");
  if (code === "TR-SA-JR") return sysAdminStages("Junior");
  return null;
}

export function stageForRound(code: string, kind: string) {
  return processForTrack(code)?.find((stage) => stage.kind === kind) ?? null;
}

function numberValue(data: Record<string, string>, name: string) {
  const raw = data[name];
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function yes(data: Record<string, string>, name: string) {
  return data[name] === "Yes";
}

function filled(data: Record<string, string>, names: string[]) {
  return names.every((name) => data[name] === "Yes" || data[name] === "No");
}

export function suggestedOutcome(
  code: string,
  kind: string,
  level: string,
  data: Record<string, string>,
) {
  if (kind === "HR_SESSION") {
    const criteria = ["H1", "H2", "H3", "H4", "S1", "S2", "S3", "P1", "P2", "P3", "P4", "P5", "P6", "A1", "A2", "A3", "A4", "I1", "I2", "I3"];
    const scores = criteria.map((name) => numberValue(data, name));
    if (scores.some((value) => value == null)) return null;
    const marks = scores as number[];
    if (!filled(data, ["hiringEvidence", "aiEvidence", "performanceEvidence", "followEvidence", "conductEvidence", "observed", "critical"])) {
      return null;
    }
    if (yes(data, "critical")) return { outcome: "DO_NOT_ADVANCE", total: sum(marks), detail: "Unresolved critical breach." };
    if (!yes(data, "observed")) return { outcome: "REASSESS", total: sum(marks), detail: "The session was not fully observed." };
    const hiring = sum(marks.slice(0, 4));
    const screening = sum(marks.slice(4, 7));
    const performance = sum(marks.slice(7, 13));
    const ai = sum(marks.slice(13, 17));
    const ownership = sum(marks.slice(17));
    const total = hiring + screening + performance + ai + ownership;
    const junior = level === "Junior";
    const pass =
      total >= (junior ? 80 : 85) &&
      hiring >= 15 &&
      screening >= 10 &&
      performance >= (junior ? 20 : 25) &&
      ai >= 15 &&
      ownership >= 10 &&
      yes(data, "hiringEvidence") &&
      yes(data, "aiEvidence") &&
      yes(data, "performanceEvidence") &&
      yes(data, "followEvidence") &&
      yes(data, "conductEvidence") &&
      Boolean(data.reviewer);
    if (pass) return { outcome: "ADVANCE", total, detail: "Track total, area minimums, evidence and reviewer sign-off are met." };
    return {
      outcome: total >= 75 ? "FURTHER_EVIDENCE" : "DO_NOT_ADVANCE",
      total,
      detail: "A complete session that misses an advancement rule stays on further evidence at 75 or above.",
    };
  }

  if (kind === "QA_SESSION") {
    const names = ["audit", "learning", "problem", "teamwork", "initiative"];
    const scores = names.map((name) => numberValue(data, name));
    if (scores.some((value) => value == null)) return null;
    const marks = scores as number[];
    if (!filled(data, ["checkedBeforeAgreeing", "changedJ", "sharedFollowThrough", "initiativeAction", "initiativeProgress", "observed", "critical", "signed"])) {
      return null;
    }
    const total = sum(marks);
    if (yes(data, "critical")) return { outcome: "DO_NOT_ADVANCE", total, detail: "Unresolved critical issue." };
    if (!yes(data, "observed")) return { outcome: "REASSESS", total, detail: "Observation was incomplete." };
    const [audit, learning, problem, teamwork, initiative] = marks;
    const pass =
      total >= 85 &&
      audit >= 24 &&
      learning >= 20 &&
      problem >= 15 &&
      teamwork >= 10 &&
      initiative >= 5 &&
      yes(data, "checkedBeforeAgreeing") &&
      yes(data, "changedJ") &&
      yes(data, "sharedFollowThrough") &&
      yes(data, "initiativeAction") &&
      yes(data, "initiativeProgress") &&
      yes(data, "signed");
    if (pass) return { outcome: "ADVANCE", total, detail: "Score, minimums, evidence and reviewer sign-off are met." };
    return {
      outcome: total >= 75 ? "FURTHER_EVIDENCE" : "DO_NOT_ADVANCE",
      total,
      detail: "A missed advancement rule is not replaced by extra marks.",
    };
  }

  if (kind === "SA_PRACTICAL") {
    const experienced = level !== "Junior";
    const areas = experienced
      ? [
          { name: "technical", weight: 30, min: 4 },
          { name: "security", weight: 25, min: 4 },
          { name: "ai", weight: 20, min: 4 },
          { name: "ownership", weight: 15, min: 3 },
          { name: "communication", weight: 10, min: 3 },
        ]
      : [
          { name: "technical", weight: 25, min: 3 },
          { name: "learning", weight: 25, min: 4 },
          { name: "security", weight: 25, min: 4 },
          { name: "ai", weight: 15, min: 3 },
          { name: "communication", weight: 10, min: 3 },
        ];
    const ratings = areas.map((area) => numberValue(data, area.name));
    if (ratings.some((value) => value == null)) return null;
    const marks = ratings as number[];
    if (!filled(data, ["reportsChecked", "explainsWork", "securityFailure", "reviewerSign", "hrGate"])) return null;
    const total = areas.reduce((sumValue, area, index) => sumValue + (marks[index] / 5) * area.weight, 0);
    if (data.environment === "Yes") {
      return { outcome: "REASSESS", total, detail: "Reschedule when the environment issue is resolved." };
    }
    const minima = areas.every((area, index) => marks[index] >= area.min);
    const pass =
      total >= (experienced ? 85 : 80) &&
      minima &&
      !yes(data, "securityFailure") &&
      yes(data, "reportsChecked") &&
      yes(data, "explainsWork") &&
      yes(data, "reviewerSign") &&
      yes(data, "hrGate");
    return {
      outcome: pass ? "ADVANCE" : "DO_NOT_ADVANCE",
      total,
      detail: pass ? "Pass total, area minimums and required checks are met." : "A high total does not override a failed minimum or security gate.",
    };
  }

  return null;
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

const REPLACEABLE = new Set([
  "Round 1 · Assessment review",
  "Round 2 · One-to-one interview",
  "Interview round",
  "Practical record",
  "Further round",
]);

export async function ensureSysAdminTracks(prisma: PrismaClient) {
  for (const item of SYSADMIN_TRACKS) {
    await prisma.assessmentTrack.upsert({
      where: { code: item.code },
      update: {
        roleName: item.roleName,
        level: item.level,
        paperKind: "ROUNDS",
        status: "ACTIVE",
        durationMin: item.durationMin,
      },
      create: {
        code: item.code,
        roleName: item.roleName,
        level: item.level,
        paperKind: "ROUNDS",
        durationMin: item.durationMin,
        status: "ACTIVE",
      },
    });
  }
}

export async function ensureHiringProcess(prisma: PrismaClient, track: { id: string; code: string }) {
  const stages = processForTrack(track.code);
  if (!stages) return;
  const rounds = await prisma.interviewRound.findMany({
    where: { trackId: track.id },
    include: { records: { select: { id: true }, take: 1 } },
    orderBy: { sortOrder: "asc" },
  });
  const already =
    rounds.length === stages.length && rounds.every((round, index) => round.kind === stages[index]?.kind);
  if (already) return;
  const replaceable =
    rounds.length === 0 ||
    (rounds.every((round) => round.records.length === 0) &&
      rounds.every((round) => REPLACEABLE.has(round.name) || stages.some((stage) => stage.kind === round.kind)));
  if (!replaceable) return;
  if (rounds.length > 0) {
    await prisma.interviewRound.deleteMany({ where: { trackId: track.id } });
  }
  for (const stage of stages) {
    const created = await prisma.interviewRound.create({
      data: {
        trackId: track.id,
        sortOrder: stage.sortOrder,
        kind: stage.kind,
        name: stage.name,
        purpose: stage.purpose,
      },
    });
    if (stage.questions.length > 0) {
      await prisma.interviewQuestion.createMany({
        data: stage.questions.map((prompt, index) => ({
          roundId: created.id,
          prompt,
          sortOrder: index + 1,
        })),
      });
    }
  }
}

export async function ensureHiringProcesses(prisma: PrismaClient) {
  const tracks = await prisma.assessmentTrack.findMany({
    where: { code: { in: ["TR-HR-13", "TR-HR-JR", "TR-QA-40", "TR-SA-13", "TR-SA-JR"] } },
    select: { id: true, code: true },
  });
  for (const track of tracks) {
    await ensureHiringProcess(prisma, track);
  }
}
