import type { PrismaClient } from "@prisma/client";

export const ROUNDS_ONLY = "ROUNDS";

export const HR_TRACKS = [
  { code: "TR-HR-13", roleName: "HR Executive", level: "Experienced" },
  { code: "TR-HR-JR", roleName: "HR Executive", level: "Junior" },
] as const;

export const HR_ROUNDS = [
  {
    sortOrder: 1,
    kind: "INTERVIEW",
    name: "Interview round",
    purpose:
      "Record the evidence interview and the live screening conversation for this candidate.",
    questions: [
      "Experienced: describe one hiring or underperformance case you personally tracked. Junior: use an internship, study, or group-responsibility example.",
      "What actions did you take, how did you follow up, what was the result, and what did you learn?",
      "Describe an AI workflow you have actually used. A practice workflow is acceptable for juniors. Do not disclose confidential employer or employee information.",
      "Conduct the live screening as H3. Probe one experience claim, answer questions, and close with an accurate next step. Do not issue an offer or promise a promotion.",
    ],
  },
  {
    sortOrder: 2,
    kind: "PRACTICAL",
    name: "Practical record",
    purpose:
      "Keep the HR Executive assessment notes for this candidate: hiring judgment, performance cases, AI check, and scores.",
    questions: [] as string[],
  },
  {
    sortOrder: 3,
    kind: "FURTHER",
    name: "Further round",
    purpose: "Keep the next round’s notes, rating, and outcome for this candidate.",
    questions: [] as string[],
  },
] as const;

export const PRACTICAL_FIELDS = [
  { name: "h1Status", label: "H1 status", hint: "Advance to screening, Clarify, or Do not advance" },
  { name: "h1Reason", label: "H1 reason" },
  { name: "h1Next", label: "H1 next verification" },
  { name: "h2Status", label: "H2 status" },
  { name: "h2Reason", label: "H2 reason" },
  { name: "h2Next", label: "H2 next verification" },
  { name: "h3Status", label: "H3 status" },
  { name: "h3Reason", label: "H3 reason" },
  { name: "h3Next", label: "H3 next verification" },
  { name: "screeningQuestions", label: "Two screening questions", rows: 3 },
  { name: "sourcing", label: "Sourcing channel and reason", rows: 2 },
  { name: "outreach", label: "Outreach", rows: 3 },
  { name: "hiringGap", label: "Hiring gap, owner and checkpoint", rows: 2 },
  { name: "caseA", label: "Case A initial action and reason", rows: 2 },
  { name: "caseAChange", label: "Case A change after verified update", rows: 2 },
  { name: "caseB", label: "Case B initial action and reason", rows: 2 },
  { name: "caseBChange", label: "Case B change after verified update", rows: 2 },
  { name: "caseC", label: "Case C initial action and reason", rows: 2 },
  { name: "caseCChange", label: "Case C change after verified update", rows: 2 },
  { name: "messageToA", label: "Message to A", rows: 3 },
  { name: "tracker", label: "Action tracker: evidence, owner, review, approval, closure", rows: 3 },
  { name: "aiPrompt", label: "AI prompt saved", rows: 3 },
  { name: "aiFirstOutput", label: "First AI output", rows: 3 },
  { name: "aiChecked", label: "Checked calculation", rows: 2 },
  { name: "aiRevised", label: "Revised AI output", rows: 3 },
] as const;

export const PRACTICAL_SCORES = [
  { name: "hiring", label: "Hiring judgment", max: 20 },
  { name: "screening", label: "Live screening", max: 15 },
  { name: "performance", label: "Performance and people judgment", max: 30 },
  { name: "ai", label: "Practical AI", max: 20 },
  { name: "ownership", label: "Ownership and learning", max: 15 },
] as const;

export const ROUND_OUTCOMES = [
  { value: "PROCEED", label: "Proceed" },
  { value: "HOLD", label: "Hold" },
  { value: "REJECT", label: "Reject" },
] as const;

export function roundOutcomeLabel(value: string) {
  return (
    ROUND_OUTCOMES.find((item) => item.value === value)?.label ||
    ({
      ADVANCE: "Advance",
      FURTHER_EVIDENCE: "Further evidence",
      DO_NOT_ADVANCE: "Do not advance",
      REASSESS: "Reassess",
    }[value] ?? "")
  );
}

export function readRoundData(dataJson: string) {
  try {
    const parsed = JSON.parse(dataJson) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => [key, value == null ? "" : String(value)]),
    );
  } catch {
    return {};
  }
}

export async function ensureHrExecutiveTracks(prisma: PrismaClient) {
  for (const item of HR_TRACKS) {
    const track = await prisma.assessmentTrack.upsert({
      where: { code: item.code },
      update: {
        roleName: item.roleName,
        level: item.level,
        paperKind: ROUNDS_ONLY,
        status: "ACTIVE",
        durationMin: 30,
      },
      create: {
        code: item.code,
        roleName: item.roleName,
        level: item.level,
        paperKind: ROUNDS_ONLY,
        durationMin: 30,
        status: "ACTIVE",
      },
    });
    const rounds = await prisma.interviewRound.findMany({
      where: { trackId: track.id },
      include: { records: { select: { id: true }, take: 1 } },
      orderBy: { sortOrder: "asc" },
    });
    const untouchedDefault =
      rounds.length === 2 &&
      rounds[0]?.name === "Round 1 · Assessment review" &&
      rounds[1]?.name === "Round 2 · One-to-one interview" &&
      rounds.every((round) => round.records.length === 0);
    if (rounds.length === 0 || untouchedDefault) {
      if (untouchedDefault) {
        await prisma.interviewRound.deleteMany({ where: { trackId: track.id } });
      }
      for (const round of HR_ROUNDS) {
        const created = await prisma.interviewRound.create({
          data: {
            trackId: track.id,
            sortOrder: round.sortOrder,
            kind: round.kind,
            name: round.name,
            purpose: round.purpose,
          },
        });
        if (round.questions.length > 0) {
          await prisma.interviewQuestion.createMany({
            data: round.questions.map((prompt, index) => ({
              roundId: created.id,
              prompt,
              sortOrder: index + 1,
            })),
          });
        }
      }
    }
  }
}

export function trackLabel(track: { roleName: string; level: string }) {
  return `${track.roleName} — ${track.level}`;
}
