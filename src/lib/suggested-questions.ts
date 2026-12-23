import { prisma } from "@/lib/db";
import { isAutoMarked } from "@/lib/module-score";
import { parseJson } from "@/lib/json";
import { responseHasAnswer } from "@/lib/question-shape";

export type SuggestedQuestion = {
  id: string;
  prompt: string;
  reason: string;
};

function isLow(score: number, maximum: number) {
  return maximum > 0 && score < maximum * 0.5;
}

function autoCorrect(responseType: string, contentJson: string, answerKey: string) {
  const content = parseJson<Record<string, unknown>>(contentJson, {});
  const key = answerKey.trim().toLowerCase();
  if (responseType === "MCQ" || responseType === "NUMERIC") {
    const value = String(content.choice ?? content.value ?? content.answer ?? "").trim().toLowerCase();
    return Boolean(value) && value === key;
  }
  if (responseType === "MULTI_SELECT") {
    const selected = Array.isArray(content.selected) ? content.selected.map(String) : [];
    const expected = key
      .split(/[,|]/)
      .map((part) => part.trim())
      .filter(Boolean)
      .sort();
    return selected.map((item) => item.toLowerCase()).sort().join(",") === expected.join(",");
  }
  return false;
}

function tagMatches(tag: string, text: string) {
  const needle = tag.trim().toLowerCase();
  if (!needle) return false;
  return text.toLowerCase().includes(needle);
}

/**
 * Rule-based suggestions for the next round.
 * A score is low when it is below 50% of its maximum.
 * The source field on FollowUpQuestion can later hold AI-generated questions.
 */
export async function suggestedQuestionsForCandidate(candidateId: string, trackId: string) {
  const [followUps, rounds, records, candidate] = await Promise.all([
    prisma.followUpQuestion.findMany({
      where: { trackId },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.interviewRound.findMany({
      where: { trackId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, sortOrder: true, name: true, questions: { select: { prompt: true, skillTag: true } } },
    }),
    prisma.candidateRoundRecord.findMany({
      where: { candidateId, round: { trackId } },
      include: {
        round: { select: { sortOrder: true, name: true } },
        criterionScores: { include: { criterion: true } },
      },
    }),
    prisma.candidate.findUnique({
      where: { id: candidateId },
      include: {
        attempts: {
          orderBy: { startedAt: "desc" },
          take: 1,
          include: {
            responses: true,
            taskMarks: true,
            assessmentVersion: {
              include: { tasks: { include: { key: true }, orderBy: { sequence: "asc" } } },
            },
          },
        },
      },
    }),
  ]);

  const lowSkills = new Map<string, string>();
  const attempt = candidate?.attempts[0];
  if (attempt?.status === "SUBMITTED") {
    for (const task of attempt.assessmentVersion.tasks) {
      const response = attempt.responses.find((item) => item.taskId === task.id);
      const mark = attempt.taskMarks.find((item) => item.taskId === task.id);
      let score: number | null = null;
      if (isAutoMarked(task)) {
        score = autoCorrect(task.responseType, response?.contentJson ?? "{}", task.key?.answerKey ?? "") ? 1 : 0;
      } else if (mark?.mark != null) {
        score = mark.mark;
      } else if (mark?.aiMark != null) {
        score = mark.aiMark;
      } else if (response && !responseHasAnswer(response.contentJson)) {
        score = 0;
      }
      if (score == null || !isLow(score, 1)) continue;
      const reason = `Low score on test task ${task.sequence}: ${task.title}`;
      for (const skill of [task.competencyName, task.title, task.sourceId, task.family]) {
        if (skill.trim()) lowSkills.set(skill.trim().toLowerCase(), reason);
      }
    }
  }

  const byRound = new Map<string, SuggestedQuestion[]>();
  for (const round of rounds) {
    const previousRecords = records.filter((record) => record.round.sortOrder < round.sortOrder);
    const previousSkills = new Map(lowSkills);
    const comments: string[] = [];
    for (const record of previousRecords) {
      if (record.notes.trim()) comments.push(record.notes);
      for (const item of record.criterionScores) {
        if (item.score == null || item.criterion.maxScore == null) continue;
        if (!isLow(item.score, item.criterion.maxScore)) continue;
        const reason = `Low score on ${item.criterion.label} in ${record.round.name}`;
        if (item.criterion.skillTag.trim()) previousSkills.set(item.criterion.skillTag.trim().toLowerCase(), reason);
        previousSkills.set(item.criterion.label.trim().toLowerCase(), reason);
      }
    }
    const commentText = comments.join("\n");
    const suggestions: SuggestedQuestion[] = [];
    const seen = new Set(round.questions.map((question) => question.prompt.trim()));
    const pool = [
      ...followUps
        .filter((item) => {
          if (!item.roundId || item.roundId === round.id) return true;
          const sourceRound = rounds.find((row) => row.id === item.roundId);
          return sourceRound != null && sourceRound.sortOrder <= round.sortOrder;
        })
        .map((item) => ({ id: item.id, prompt: item.prompt, skillTag: item.skillTag })),
      ...rounds
        .filter((item) => item.sortOrder < round.sortOrder)
        .flatMap((item) => item.questions.map((question, index) => ({
          id: `${item.id}-${index}`,
          prompt: question.prompt,
          skillTag: question.skillTag,
        }))),
    ];
    for (const item of pool) {
      const prompt = item.prompt.trim();
      if (!prompt || seen.has(prompt)) continue;
      const tag = item.skillTag.trim().toLowerCase();
      let reason = "";
      for (const [skill, skillReason] of previousSkills) {
        if (tag && (tag === skill || tag.includes(skill) || skill.includes(tag))) {
          reason = skillReason;
          break;
        }
      }
      if (!reason && tag && tagMatches(tag, commentText)) {
        reason = "Mentioned in the previous interviewer's comments";
      }
      if (!reason) continue;
      seen.add(prompt);
      suggestions.push({ id: item.id, prompt, reason });
    }
    byRound.set(round.id, suggestions.slice(0, 8));
  }
  return byRound;
}
