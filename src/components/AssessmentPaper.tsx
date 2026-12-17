"use client";

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { parseJson } from "@/lib/json";
import { permissionText } from "@/lib/question-shape";
import type { PracticalTaskView } from "@/lib/practical-task";
import { ResourceFields, TaskForm, type ResourceLog } from "@/components/TaskForm";
import { TaskFileUpload, type UploadedFile } from "@/components/TaskFileUpload";
import { taskOnlyMaterial } from "@/lib/briefing-text";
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
  tasks,
}: {
  token: string;
  paperName: string;
  briefing: string;
  files: { href: string; label: string; external?: boolean }[];
  tasks: PaperTask[];
}) {
  const learnTask = tasks.find((item) => item.family === "A");
  const previousLearnJson = learnTask?.initialContent ?? null;
  const paperNames = [...new Set(tasks.map((task) => task.sourcePaper?.trim()).filter(Boolean))];
  const grouped = paperNames.length > 1;
  const [answered, setAnswered] = useState(() =>
    tasks.filter((task) => answerStarted(parseJson(task.initialContent, {}))).map((task) => task.id),
  );
  const answeredCount = answered.length;
  const progress = tasks.length === 0 ? 0 : Math.round((answeredCount / tasks.length) * 100);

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

      {briefing.trim() ? (
        <section className="paper-briefing mt-8">
          <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Assessment briefing</p>
          <BriefingHtml text={briefing} className="mt-3" />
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

      <div className="mt-8 space-y-6">
        {tasks.map((task, index) => {
          const previousPaper = index > 0 ? tasks[index - 1]?.sourcePaper?.trim() : "";
          const paper = task.sourcePaper?.trim() ?? "";
          const showPaper = grouped && paper && paper !== previousPaper;
          return (
            <div key={task.id}>
              {showPaper ? (
                <h2 className="mb-4 font-serif text-2xl tracking-tight">{paper}</h2>
              ) : null}
              <TaskBlock
                task={task}
                taskCount={tasks.length}
                briefing={briefing}
                previousLearnJson={task.family === "C" ? previousLearnJson : null}
                onAnswered={(ready) => {
                  setAnswered((current) => {
                    const has = current.includes(task.id);
                    if (ready && !has) return [...current, task.id];
                    if (!ready && has) return current.filter((id) => id !== task.id);
                    return current;
                  });
                }}
              />
            </div>
          );
        })}
      </div>

      <form action={submitAttempt.bind(null, token)} className="paper-submit mt-8">
        <p className="text-sm leading-6 text-ink-soft">
          Check your answers above. After you submit, you cannot change them.
        </p>
        <button className="btn-accent mt-4 rounded-md px-5 py-2.5 text-sm font-medium">
          Submit assessment
        </button>
      </form>
    </div>
  );
}

function TaskBlock({
  task,
  taskCount,
  briefing,
  previousLearnJson,
  onAnswered,
}: {
  task: PaperTask;
  taskCount: number;
  briefing: string;
  previousLearnJson?: string | null;
  onAnswered: (ready: boolean) => void;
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
            <p className="whitespace-pre-wrap text-base leading-7">{task.instructions}</p>
          )}
          <div className="paper-answer mt-5">
            <TaskForm
              task={task}
              content={content}
              setContent={updateContent}
              previousLearn={previousLearn}
              practical={task.practical}
            />
            {task.allowUpload ? (
              <TaskFileUpload
                taskId={task.id}
                files={Array.isArray(content.files) ? (content.files as UploadedFile[]) : []}
                onChange={(files) => updateContent((current) => ({ ...current, files }))}
              />
            ) : null}
            {task.aiAllowed || task.searchAllowed ? (
              <ResourceFields log={log} setLog={updateLog} />
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
