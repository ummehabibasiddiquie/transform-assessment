import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const PROCEED = new Set(["PROCEED", "ADVANCE"]);
const HOLD = new Set(["HOLD", "FURTHER_EVIDENCE", "REASSESS", "RESCHEDULE"]);
const REJECT = new Set(["REJECT", "DO_NOT_ADVANCE"]);

type CriterionSeed = {
  name: string;
  label: string;
  maxScore: number;
  guidance: string;
  skillTag: string;
};

type RoundSeed = {
  durationMin: number | null;
  guidance: string;
  criteria: CriterionSeed[];
  questionTags: string[];
  followUps: { skillTag: string; prompt: string }[];
};

function hrCriteria(): CriterionSeed[] {
  const rows: [string, string, string, string][] = [
    ["H1", "H1 Correct profile decisions", "hiring", "Guidance only. Former area note: hiring minimum 15/20."],
    ["H2", "H2 Job-related probes", "hiring", "Guidance only. Former area note: hiring minimum 15/20."],
    ["H3", "H3 Sourcing and honest outreach", "hiring", "Guidance only. Former area note: hiring minimum 15/20."],
    ["H4", "H4 Hiring gap, owner and checkpoint", "hiring", "Guidance only. Former area note: hiring minimum 15/20."],
    ["S1", "S1 Fit facts and probed example", "screening", "Guidance only. Former area note: screening minimum 10/15."],
    ["S2", "S2 Role explanation and promotion request", "screening", "Guidance only. Former area note: screening minimum 10/15."],
    ["S3", "S3 Close with remaining screening, not an offer", "screening", "Guidance only. Former area note: screening minimum 10/15."],
    ["P1", "P1 Separate the three performance cases", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["P2", "P2 Manager pressure and employee account", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["P3", "P3 Message to A without prejudging punishment", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["P4", "P4 Revise after the verified update", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["P5", "P5 Tracker with owner, review, approval and closure", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["P6", "P6 Standard and authorised next action", "performance", "Guidance only. Former area note: performance minimum depends on level."],
    ["A1", "A1 Source-based prompt and usable output", "ai", "Guidance only. Former area note: AI minimum 15/20."],
    ["A2", "A2 Independent check of the first result", "ai", "Guidance only. Former area note: AI minimum 15/20."],
    ["A3", "A3 Changed input and verified rerun", "ai", "Guidance only. Former area note: AI minimum 15/20."],
    ["A4", "A4 Reuse, benefit check and personal data", "ai", "Guidance only. Former area note: AI minimum 15/20."],
    ["I1", "I1 Ownership account", "ownership", "Guidance only. Former area note: ownership minimum 10/15."],
    ["I2", "I2 Mistake or feedback and later check", "ownership", "Guidance only. Former area note: ownership minimum 10/15."],
    ["I3", "I3 Actual AI workflow with checks", "ownership", "Guidance only. Former area note: ownership minimum 10/15."],
  ];
  return rows.map(([name, label, skillTag, guidance]) => ({
    name,
    label,
    maxScore: 5,
    guidance,
    skillTag,
  }));
}

function packageFollowUps(tags: string[], prompts: string[]) {
  return prompts.map((prompt, index) => ({
    skillTag: tags[index] ?? tags[tags.length - 1] ?? "",
    prompt,
  }));
}

function roundSeed(code: string, kind: string, level: string, questions: string[]): RoundSeed | null {
  const junior = level === "Junior" || level === "Fresher";
  if (kind === "HR_SESSION") {
    const tags = ["hiring", "screening", "screening", "performance", "performance", "ai", "ownership", "ai"];
    return {
      durationMin: 30,
      guidance: junior
        ? "Guidance only. Former note: junior total 80/100, AI minimum 15/20. Timing: 0–7 hiring decisions; 7–12 live H3 screening; 12–20 performance cases; 20–25 live AI; 25–30 ownership and learning. HR records. Reviewer confirms. No automatic pass or fail."
        : "Guidance only. Former note: experienced total 85/100, AI minimum 15/20. Timing: 0–7 hiring decisions; 7–12 live H3 screening; 12–20 performance cases; 20–25 live AI; 25–30 ownership and learning. HR records. Reviewer confirms. No automatic pass or fail.",
      criteria: hrCriteria(),
      questionTags: tags,
      followUps: packageFollowUps(tags, questions),
    };
  }
  if (kind === "QA_SESSION") {
    const tags = ["Accuracy", "Problem solving", "Teamwork and integrity", "Teamwork and integrity", "Initiative"];
    const followUps = packageFollowUps(tags, questions);
    if (questions[0]) followUps.push({ skillTag: "Learning", prompt: questions[0] });
    return {
      durationMin: 40,
      guidance:
        "Guidance only. Former note: total 85/100; audit minimum 24/30; learning 20/25; problem solving 15/20; teamwork 10/15; initiative 5/10. Timing: 0–3 give the test; 3–13 first audit; 13–16 save work; 16–23 update card; 23–30 problem; 30–36 disagreement and integrity; 36–40 initiative. No automatic pass or fail.",
      criteria: [
        { name: "audit", label: "Audit", maxScore: 30, guidance: "Guidance only. Former note: minimum 24/30.", skillTag: "Accuracy" },
        { name: "learning", label: "Learning", maxScore: 25, guidance: "Guidance only. Former note: minimum 20/25.", skillTag: "Learning" },
        { name: "problem", label: "Problem solving", maxScore: 20, guidance: "Guidance only. Former note: minimum 15/20.", skillTag: "Problem solving" },
        { name: "teamwork", label: "Teamwork", maxScore: 15, guidance: "Guidance only. Former note: minimum 10/15.", skillTag: "Teamwork and integrity" },
        { name: "initiative", label: "Initiative", maxScore: 10, guidance: "Guidance only. Former note: minimum 5/10.", skillTag: "Initiative" },
      ],
      questionTags: tags,
      followUps,
    };
  }
  if (kind === "REFERENCE") {
    return {
      durationMin: null,
      guidance:
        "Guidance only. Before the hiring decision, and with the candidate’s consent, verify what the person owned. Do not request confidential prior-employer files. A restrictive reference policy is not a failure by itself. No automatic pass or fail.",
      criteria: [],
      questionTags: ["reference", "reference", "reference"],
      followUps: packageFollowUps(["reference", "reference", "reference"], questions),
    };
  }
  if (kind === "SA_SCREEN") {
    const tags = junior ? ["technical", "ai", "communication"] : ["technical", "technical", "ai", "communication"];
    return {
      durationMin: 15,
      guidance: "Guidance only. 15-minute screen for evidence, communication, role-level fit and practical availability. HR. No automatic pass or fail.",
      criteria: [],
      questionTags: tags,
      followUps: packageFollowUps(tags, questions),
    };
  }
  if (kind === "SA_TECH") {
    const tags = ["technical", "technical", "technical", "ai"];
    return {
      durationMin: 20,
      guidance:
        "Guidance only. 20-minute walkthrough. Share the network and device card only when this round begins. Qualified technical reviewer. HR records. No automatic pass or fail.",
      criteria: [],
      questionTags: tags,
      followUps: packageFollowUps(tags, questions),
    };
  }
  if (kind === "SA_PRACTICAL") {
    const experienced = code === "TR-SA-13" || level === "Experienced";
    const criteria: CriterionSeed[] = experienced
      ? [
          { name: "technical", label: "Technical diagnosis and report", maxScore: 5, guidance: "Guidance only. Former note: weight 30, minimum rating 4.", skillTag: "technical" },
          { name: "security", label: "Security and change judgement", maxScore: 5, guidance: "Guidance only. Former note: weight 25, minimum rating 4.", skillTag: "security" },
          { name: "ai", label: "AI and automation", maxScore: 5, guidance: "Guidance only. Former note: weight 20, minimum rating 4.", skillTag: "ai" },
          { name: "ownership", label: "Ownership and prioritisation", maxScore: 5, guidance: "Guidance only. Former note: weight 15, minimum rating 3.", skillTag: "ownership" },
          { name: "communication", label: "Communication and teamwork", maxScore: 5, guidance: "Guidance only. Former note: weight 10, minimum rating 3.", skillTag: "communication" },
        ]
      : [
          { name: "technical", label: "Technical fundamentals and report", maxScore: 5, guidance: "Guidance only. Former note: weight 25, minimum rating 3.", skillTag: "technical" },
          { name: "learning", label: "Learning and adaptation", maxScore: 5, guidance: "Guidance only. Former note: weight 25, minimum rating 4.", skillTag: "learning" },
          { name: "security", label: "Security judgement and escalation", maxScore: 5, guidance: "Guidance only. Former note: weight 25, minimum rating 4.", skillTag: "security" },
          { name: "ai", label: "AI use and verification", maxScore: 5, guidance: "Guidance only. Former note: weight 15, minimum rating 3.", skillTag: "ai" },
          { name: "communication", label: "Communication and teamwork", maxScore: 5, guidance: "Guidance only. Former note: weight 10, minimum rating 3.", skillTag: "communication" },
        ];
    return {
      durationMin: experienced ? 60 : 45,
      guidance: experienced
        ? "Guidance only. Former note: experienced practical total 85. Timing: 0–10 triage; 10–25 diagnosis; 25–45 report and AI review; 45–52 live change; 52–60 explanation. An environment issue is a Hold note, not an automatic reschedule outcome. No automatic pass or fail."
        : "Guidance only. Former note: junior practical total 80. Timing: 0–8 triage; 8–18 network reasoning; 18–30 report and AI review; 30–37 live change; 37–45 explanation. An environment issue is a Hold note, not an automatic reschedule outcome. No automatic pass or fail.",
      criteria,
      questionTags: ["technical", "ai"],
      followUps: packageFollowUps(["technical", "ai"], questions),
    };
  }
  if (kind === "SA_FINAL") {
    const tags = ["security", "ownership", "communication"];
    return {
      durationMin: 15,
      guidance: "Guidance only. 15-minute hiring-manager interview on judgement, ownership and user support. No automatic pass or fail.",
      criteria: [],
      questionTags: tags,
      followUps: packageFollowUps(tags, questions),
    };
  }
  return {
    durationMin: null,
    guidance: "",
    criteria: [],
    questionTags: questions.map(() => ""),
    followUps: [],
  };
}

function mappedOutcome(outcome: string) {
  if (PROCEED.has(outcome)) return "PROCEED";
  if (HOLD.has(outcome)) return "HOLD";
  if (REJECT.has(outcome)) return "REJECT";
  return outcome;
}

function mappedDecision(outcome: string) {
  const normalized = outcome.trim().toUpperCase().replaceAll(" ", "_");
  if (normalized === "STRONG_HIRE" || outcome.trim() === "Strong Hire") return "HIRE";
  return outcome;
}

async function main() {
  const tracks = await prisma.assessmentTrack.findMany({
    include: {
      interviewRounds: {
        orderBy: { sortOrder: "asc" },
        include: { questions: { orderBy: { sortOrder: "asc" } }, records: true, criteria: true },
      },
    },
    orderBy: { code: "asc" },
  });

  let tracksUpdated = 0;
  let roundsUpdated = 0;
  let questionsTagged = 0;
  let criteriaUpserted = 0;
  let followUpsCreated = 0;
  let recordsMapped = 0;
  let scoresCopied = 0;

  for (const track of tracks) {
    const description =
      track.description.trim() ||
      track.parentProfile.trim() ||
      `${track.roleName}${track.level ? `, ${track.level}` : ""}.`;
    await prisma.assessmentTrack.update({
      where: { id: track.id },
      data: {
        description,
        onlinePaper: track.paperKind !== "ROUNDS",
      },
    });
    tracksUpdated += 1;

    for (const round of track.interviewRounds) {
      const kind = round.kind.trim() === "" ? "GENERAL" : round.kind;
      const prompts = round.questions.map((question) => question.prompt);
      const seed = roundSeed(track.code, kind, track.level, prompts);
      await prisma.interviewRound.update({
        where: { id: round.id },
        data: {
          kind,
          durationMin: seed?.durationMin ?? null,
          guidance: round.guidance.trim() || seed?.guidance || "",
        },
      });
      roundsUpdated += 1;

      for (const [index, question] of round.questions.entries()) {
        const skillTag = question.skillTag.trim() || seed?.questionTags[index] || "";
        if (skillTag && skillTag !== question.skillTag) {
          await prisma.interviewQuestion.update({
            where: { id: question.id },
            data: { skillTag },
          });
          questionsTagged += 1;
        }
      }

      for (const [index, criterion] of (seed?.criteria ?? []).entries()) {
        await prisma.roundCriterion.upsert({
          where: { roundId_name: { roundId: round.id, name: criterion.name } },
          update: {
            label: criterion.label,
            maxScore: criterion.maxScore,
            guidance: criterion.guidance,
            skillTag: criterion.skillTag,
            sortOrder: index + 1,
          },
          create: {
            roundId: round.id,
            name: criterion.name,
            label: criterion.label,
            maxScore: criterion.maxScore,
            guidance: criterion.guidance,
            skillTag: criterion.skillTag,
            sortOrder: index + 1,
          },
        });
        criteriaUpserted += 1;
      }

      const existingFollowUps = await prisma.followUpQuestion.findMany({
        where: { trackId: track.id, roundId: round.id },
        select: { prompt: true, skillTag: true },
      });
      const seen = new Set(existingFollowUps.map((item) => `${item.skillTag}\n${item.prompt}`));
      let sortOrder = existingFollowUps.length;
      for (const item of seed?.followUps ?? []) {
        const key = `${item.skillTag}\n${item.prompt}`;
        if (seen.has(key)) continue;
        sortOrder += 1;
        await prisma.followUpQuestion.create({
          data: {
            trackId: track.id,
            roundId: round.id,
            skillTag: item.skillTag,
            prompt: item.prompt,
            sortOrder,
            source: "PACKAGE",
          },
        });
        seen.add(key);
        followUpsCreated += 1;
      }

      const criteria = await prisma.roundCriterion.findMany({ where: { roundId: round.id } });
      for (const record of round.records) {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(record.dataJson || "{}") as Record<string, unknown>;
        } catch {
          data = {};
        }
        const nextOutcome = mappedOutcome(record.outcome);
        if (record.outcome && nextOutcome !== record.outcome && !data.legacyOutcome) {
          data.legacyOutcome = record.outcome;
        }
        const interviewer = record.interviewerId
          ? await prisma.user.findUnique({ where: { id: record.interviewerId }, select: { name: true } })
          : null;
        await prisma.candidateRoundRecord.update({
          where: { id: record.id },
          data: {
            outcome: nextOutcome,
            dataJson: JSON.stringify(data),
            interviewerName: record.interviewerName || interviewer?.name || "",
            recordedAt: record.recordedAt ?? record.updatedAt,
          },
        });
        recordsMapped += 1;
        for (const criterion of criteria) {
          const raw = data[criterion.name];
          const score = typeof raw === "number" ? raw : raw == null || raw === "" ? null : Number(raw);
          if (score == null || !Number.isFinite(score)) continue;
          await prisma.roundCriterionScore.upsert({
            where: { recordId_criterionId: { recordId: record.id, criterionId: criterion.id } },
            update: { score },
            create: { recordId: record.id, criterionId: criterion.id, score },
          });
          scoresCopied += 1;
        }
      }
    }
  }

  const decisions = await prisma.decision.findMany();
  let decisionsMapped = 0;
  for (const decision of decisions) {
    const next = mappedDecision(decision.outcome);
    if (next === decision.outcome) continue;
    await prisma.decision.update({
      where: { id: decision.id },
      data: {
        legacyOutcome: decision.legacyOutcome || decision.outcome,
        outcome: next,
      },
    });
    decisionsMapped += 1;
  }

  const roleRows = await prisma.assessmentTrack.findMany({
    orderBy: { code: "asc" },
    select: {
      code: true,
      roleName: true,
      level: true,
      onlinePaper: true,
      description: true,
      interviewRounds: {
        select: {
          kind: true,
          durationMin: true,
          questions: { select: { id: true } },
          criteria: { select: { id: true } },
          followUpQuestions: { select: { id: true } },
        },
      },
      followUpQuestions: { select: { id: true } },
    },
  });

  console.log(
    JSON.stringify(
      {
        backupNote: "Schema push completed before this backfill.",
        updated: {
          tracksUpdated,
          roundsUpdated,
          questionsTagged,
          criteriaUpserted,
          followUpsCreated,
          recordsMapped,
          scoresCopied,
          decisionsMapped,
        },
        counts: {
          AssessmentTrack: await prisma.assessmentTrack.count(),
          InterviewRound: await prisma.interviewRound.count(),
          InterviewQuestion: await prisma.interviewQuestion.count(),
          RoundCriterion: await prisma.roundCriterion.count(),
          RoundCriterionScore: await prisma.roundCriterionScore.count(),
          FollowUpQuestion: await prisma.followUpQuestion.count(),
          CandidateRoundRecord: await prisma.candidateRoundRecord.count(),
          CandidateFile: await prisma.candidateFile.count(),
          Decision: await prisma.decision.count(),
          Candidate: await prisma.candidate.count(),
          Attempt: await prisma.attempt.count(),
          Assessment: await prisma.assessment.count(),
        },
        roles: roleRows.map((role) => ({
          code: role.code,
          roleName: role.roleName,
          level: role.level,
          onlinePaper: role.onlinePaper,
          descriptionChars: role.description.length,
          rounds: role.interviewRounds.length,
          kinds: role.interviewRounds.map((round) => round.kind),
          durations: role.interviewRounds.map((round) => round.durationMin),
          questions: role.interviewRounds.reduce((sum, round) => sum + round.questions.length, 0),
          criteria: role.interviewRounds.reduce((sum, round) => sum + round.criteria.length, 0),
          followUps: role.followUpQuestions.length,
        })),
        candidates: await prisma.candidate.findMany({ select: { status: true, email: true } }),
        attempts: await prisma.attempt.findMany({ select: { status: true } }),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
