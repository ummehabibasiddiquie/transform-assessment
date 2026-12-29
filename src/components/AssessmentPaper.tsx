"use client";

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { parseJson } from "@/lib/json";
import { permissionText } from "@/lib/question-shape";
import type { PracticalTaskView } from "@/lib/practical-task";
import { ResourceFields, TaskForm, type ResourceLog } from "@/components/TaskForm";
import { TaskFileUpload, type UploadedFile } from "@/components/TaskFileUpload";
import { briefingWorthShowing, taskOnlyMaterial, uploadTaskInstructions } from "@/lib/briefing-text";
import { TaskUnlockWait } from "@/components/TaskUnlockWait";
import { BriefingHtml } from "@/components/BriefingHtml";
import { submitAttempt } from "@/lib/actions";

export type PaperTask = {
  id: string;
  sequence: number;
  family: string;
  title: string;
  instructions: string;
  referenceMaterial: string;
  timeLimitMin: number | null;
  aiAllowed: boolean;
  searchAllowed?: boolean;
  responseType?: string;
  optionsJson?: string;
  module?: string;
  allowUpload?: boolean;
  fileTaskNote?: string;
  unlockAfterMin?: number | null;
  sourcePaper?: string;
  locked?: boolean;
  remainingMs?: number;
  initialContent: string;
  initialLog: string;
  practical?: PracticalTaskView | null;
};

function answerStarted(content: Record<string, unknown>) {
  return Object.entries(content).some(([key, value]) => {
    if (key === "files") return Array.isArray(value) && value.length > 0;
    if (typeof value === "string") return value.trim().length > 0;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === "object") {
      return Object.values(value as Record<string, unknown>).some((item) => String(item ?? "").trim());
    }
    return false;
  });
}

export function AssessmentPaper({
  token,
  paperName,
  briefing,
  files,
  workFiles = [],
  workFileMissing = false,
  workFileLabel = "Excel file",
  initialSequence = 1,
  tasks,
}: {
  token: string;
  paperName: string;
  briefing: string;
  files: { href: string; label: string; external?: boolean }[];
  workFiles?: { href: string; label: string; kind: "sheet" | "doc"; viewOnly?: boolean }[];
  workFileMissing?: boolean;
  workFileLabel?: string;
  initialSequence?: number;
  tasks: PaperTask[];
}) {
  const learnTask = tasks.find((item) => item.family === "A");
  const previousLearnJson = learnTask?.initialContent ?? null;
  const startIndex = Math.max(
    0,
    tasks.findIndex((task) => task.sequence === initialSequence),
  );
  const [index, setIndex] = useState(startIndex === -1 ? 0 : startIndex);
  const [answered, setAnswered] = useState(() =>
    tasks.filter((task) => answerStarted(parseJson(task.initialContent, {}))).map((task) => task.id),
  );
  const answeredCount = answered.length;
  const progress = tasks.length === 0 ? 0 : Math.round((answeredCount / tasks.length) * 100);
  const current = tasks[index] ?? tasks[0];
  const last = index >= tasks.length - 1;
  const showBriefing = briefingWorthShowing(briefing);
  const briefingOnTask = showBriefing && tasks.length === 1;
  const drafts = useRef<Record<string, { content: Record<string, unknown>; log: ResourceLog }>>(
    Object.fromEntries(
      tasks.map((task) => [
        task.id,
        {
          content: parseJson(task.initialContent, {}),
          log: parseJson(task.initialLog, { tools: "", verified: "" }),
        },
      ]),
    ),
  );

  async function goTo(nextIndex: number) {
    const next = tasks[nextIndex];
    if (!next || !current) return;
    const draft = drafts.current[current.id];
    if (draft && !current.locked) {
      await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: current.id,
          sequence: next.sequence,
          content: draft.content,
          resourceLog: draft.log,
        }),
      });
    }
    setIndex(nextIndex);
    window.history.replaceState(null, "", `/a/${token}/paper?task=${next.sequence}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 lg:py-12">
      <div className="paper-progress">
        <div className="flex items-end justify-between gap-4">
          <h1 className="font-serif text-3xl tracking-tight">{paperName}</h1>
          <p className="text-sm text-ink-soft">
            {answeredCount} of {tasks.length} answered
          </p>
        </div>
        <div className="paper-progress-track" aria-hidden="true">
          <div className="paper-progress-fill" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {showBriefing && !briefingOnTask ? (
        <section className="paper-task mt-8">
          <div className="paper-task-head">
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Assessment</p>
              <h2 className="mt-1 font-serif text-2xl tracking-tight">Briefing</h2>
            </div>
          </div>
          <div className="px-5 py-5">
            <BriefingHtml text={briefing} />
          </div>
        </section>
      ) : null}

      {workFiles.length > 0 || workFileMissing ? (
        <section className="paper-work mt-4">
          <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Work file for this assessment</p>
          {workFiles.length > 0 ? (
            <>
              <p className="mt-3 text-sm leading-6 text-ink">
                Work in this {workFiles.some((file) => file.kind === "doc") && workFiles.some((file) => file.kind === "sheet")
                  ? "Excel file and Word file"
                  : workFiles[0]?.kind === "doc"
                    ? "Word file"
                    : "Excel file"}{" "}
                for this assessment. Open it, complete the work there, then return to this page.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {workFiles.map((file) => (
                  <a
                    key={file.href}
                    className="btn-accent rounded-md px-5 py-2.5 text-sm font-medium"
                    href={file.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {file.kind === "doc" ? "Open the Word file" : "Open the Excel file"}
                  </a>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm leading-6 text-ink">
              The {workFileLabel} for this assessment is not ready yet. Ask the hiring team before you start the tasks.
            </p>
          )}
        </section>
      ) : null}

      {files.length > 0 ? (
        <section className="paper-files mt-4">
          <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Open for this assessment</p>
          <ul className="mt-3 space-y-2">
            {files.map((file) => (
              <li key={file.href}>
                <a
                  className="paper-file-link"
                  href={file.href}
                  target={file.external ? "_blank" : undefined}
                  rel={file.external ? "noreferrer" : undefined}
                >
                  {file.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-8">
        {tasks.map((task) => (
          <div key={task.id} hidden={task.id !== current?.id}>
            <TaskBlock
              task={task}
              taskCount={tasks.length}
              briefing={briefing}
              paperBriefing={briefingOnTask ? briefing : ""}
              previousLearnJson={task.family === "C" ? previousLearnJson : null}
              onDraft={(content, log) => {
                drafts.current[task.id] = { content, log };
              }}
              onAnswered={(ready) => {
                setAnswered((currentAnswered) => {
                  const has = currentAnswered.includes(task.id);
                  if (ready && !has) return [...currentAnswered, task.id];
                  if (!ready && has) return currentAnswered.filter((id) => id !== task.id);
                  return currentAnswered;
                });
              }}
            />
          </div>
        ))}
      </div>

      <div className="paper-nav mt-6">
        {index > 0 ? (
          <button
            type="button"
            className="rounded-md border border-line px-4 py-2.5 text-sm"
            onClick={() => goTo(index - 1)}
          >
            Back to task {tasks[index - 1]?.sequence}
          </button>
        ) : (
          <span />
        )}
        {last ? (
          <form action={submitAttempt.bind(null, token)}>
            <button className="btn-accent rounded-md px-5 py-2.5 text-sm font-medium">
              Submit assessment
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="btn-primary rounded-md px-5 py-2.5 text-sm font-medium"
            onClick={() => goTo(index + 1)}
          >
            Next: task {tasks[index + 1]?.sequence}
          </button>
        )}
      </div>
      {last ? (
        <p className="mt-3 text-sm leading-6 text-ink-soft">
          After you submit, you cannot change your answers.
        </p>
      ) : null}
    </div>
  );
}

function TaskBlock({
  task,
  taskCount,
  briefing,
  paperBriefing = "",
  previousLearnJson,
  onAnswered,
  onDraft,
}: {
  task: PaperTask;
  taskCount: number;
  briefing: string;
  paperBriefing?: string;
  previousLearnJson?: string | null;
  onAnswered: (ready: boolean) => void;
  onDraft: (content: Record<string, unknown>, log: ResourceLog) => void;
}) {
  const [content, setContent] = useState<Record<string, unknown>>(
    parseJson(task.initialContent, {}),
  );
  const [log, setLog] = useState<ResourceLog>(
    parseJson(task.initialLog, { tools: "", verified: "" }),
  );
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const previousLearn = useMemo(
    () => (previousLearnJson ? parseJson<Record<string, unknown>>(previousLearnJson, {}) : null),
    [previousLearnJson],
  );
  const situation = taskOnlyMaterial(briefing, task.referenceMaterial);
  const started = answerStarted(content);

  const updateContent: Dispatch<SetStateAction<Record<string, unknown>>> = (value) => {
    setDirty(true);
    setContent(value);
  };
  const updateLog: Dispatch<SetStateAction<ResourceLog>> = (value) => {
    setDirty(true);
    setLog(value);
  };

  useEffect(() => {
    onDraft(content, log);
  }, [content, log, onDraft]);

  useEffect(() => {
    onAnswered(started);
  }, [onAnswered, started]);

  useEffect(() => {
    if (!dirty || task.locked) return;
    const handle = window.setTimeout(async () => {
      setStatus("Saving…");
      const response = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: task.id,
          sequence: task.sequence,
          content,
          resourceLog: log,
        }),
      });
      setStatus(response.ok ? "Saved" : "Could not save — check your connection and try again.");
    }, 800);
    return () => window.clearTimeout(handle);
  }, [content, dirty, log, task.id, task.locked, task.sequence]);

  return (
    <section id={`task-${task.sequence}`} className={`paper-task scroll-mt-8${started ? " is-started" : ""}`}>
      <div className="paper-task-head">
        <span className="paper-task-index">{task.sequence}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">
            Task {task.sequence} of {taskCount}
          </p>
          <h2 className="mt-1 font-serif text-2xl tracking-tight">{task.title}</h2>
        </div>
        {status ? <p className="paper-save">{status}</p> : null}
      </div>
      {task.locked ? (
        <div className="px-5 py-5">
          <TaskUnlockWait
            compact
            unlockAfterMin={task.unlockAfterMin ?? 0}
            remainingMs={task.remainingMs ?? 0}
          />
        </div>
      ) : (
        <div className="px-5 py-5">
          {paperBriefing ? (
            <div className="mb-5">
              <BriefingHtml text={paperBriefing} />
            </div>
          ) : null}
          {task.aiAllowed || task.searchAllowed ? (
            <p className="mb-4 text-sm leading-6 text-ink-soft">
              {permissionText(task.aiAllowed, task.searchAllowed ?? task.aiAllowed)}
            </p>
          ) : null}
          {situation ? (
            <div className="mb-4">
              <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Situation and data</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-7">{situation}</p>
            </div>
          ) : null}
          {task.practical ? null : (
            <p className="whitespace-pre-wrap text-base leading-7">
              {task.allowUpload ? uploadTaskInstructions(task.instructions) : task.instructions}
            </p>
          )}
          {task.fileTaskNote ? (
            <p className="mt-4 text-sm leading-6 text-ink">{task.fileTaskNote}</p>
          ) : null}
          <div className="paper-answer mt-5">
            {task.allowUpload ? (
              <TaskFileUpload
                taskId={task.id}
                files={Array.isArray(content.files) ? (content.files as UploadedFile[]) : []}
                onChange={(files) => updateContent((current) => ({ ...current, files }))}
              />
            ) : (
              <>
                <TaskForm
                  task={task}
                  content={content}
                  setContent={updateContent}
                  previousLearn={previousLearn}
                  practical={task.practical}
                />
                {task.aiAllowed || task.searchAllowed ? (
                  <ResourceFields log={log} setLog={updateLog} />
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
