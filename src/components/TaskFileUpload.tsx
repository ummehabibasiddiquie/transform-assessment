"use client";

import { useRef, useState } from "react";

export type UploadedFile = { name: string; size: number; stored: string };

const ACCEPT = ".zip,.xlsx,.xls,.docx,.doc,.pdf,.csv";
const ALLOWED = new Set(["zip", "xlsx", "xls", "docx", "doc", "pdf", "csv"]);
const MAX_BYTES = 15 * 1024 * 1024;

function fileSizeLabel(size: number) {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

function extensionOf(name: string) {
  const parts = name.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

export function TaskFileUpload({
  taskId,
  files,
  onChange,
}: {
  taskId: string;
  files: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(files.length > 0 ? "File saved with this task." : "");

  async function addFiles(chosen: File[]) {
    if (chosen.length === 0 || busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    let current = files;
    try {
      for (const file of chosen) {
        if (!ALLOWED.has(extensionOf(file.name))) {
          setError(`${file.name} is not a zip, Word, Excel, PDF, or CSV file.`);
          break;
        }
        if (file.size > MAX_BYTES) {
          setError(`${file.name} is larger than 15 MB.`);
          break;
        }
        setStatus(`Uploading ${file.name}…`);
        const body = new FormData();
        body.set("taskId", taskId);
        body.set("file", file);
        const response = await fetch("/api/upload", { method: "POST", body });
        const payload = (await response.json()) as {
          error?: string;
          file?: UploadedFile;
          files?: UploadedFile[];
        };
        if (!response.ok || !payload.file) {
          setError(payload.error ?? "Could not upload that file. Try again.");
          setStatus("");
          setBusy(false);
          return;
        }
        current = payload.files ?? [
          ...current.filter((item) => item.stored !== payload.file!.stored),
          payload.file,
        ];
        onChange(current);
      }
      if (current.length > 0) setStatus("File saved with this task.");
    } catch {
      setError("The upload did not finish. Check your connection and try again.");
      setStatus("");
    }
    setBusy(false);
  }

  async function removeFile(stored: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("Removing file…");
    try {
      const body = new FormData();
      body.set("taskId", taskId);
      body.set("action", "remove");
      body.set("stored", stored);
      const response = await fetch("/api/upload", { method: "POST", body });
      const payload = (await response.json()) as { error?: string; files?: UploadedFile[] };
      if (!response.ok || !payload.files) {
        setError(payload.error ?? "Could not remove that file. Try again.");
        setStatus("");
        setBusy(false);
        return;
      }
      onChange(payload.files);
      setStatus(payload.files.length > 0 ? "File saved with this task." : "");
    } catch {
      setError("Could not remove that file. Check your connection and try again.");
      setStatus("");
    }
    setBusy(false);
  }

  return (
    <div>
      <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Upload your file</p>
      <p className="mt-2 text-sm leading-6 text-ink">
        Put the work in the file. This task does not need a typed answer.
      </p>
      <div
        className={`mt-4 rounded-lg border border-dashed px-4 py-6 text-center ${
          dragging ? "border-clay bg-paper-2" : "border-line bg-paper"
        }`}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          if (event.currentTarget.contains(event.relatedTarget as Node)) return;
          setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void addFiles([...event.dataTransfer.files]);
        }}
      >
        <p className="text-sm leading-6 text-ink">Drop the file here, or choose it from your computer.</p>
        <p className="mt-1 text-sm leading-6 text-ink-soft">
          Zip, Word, Excel, PDF, or CSV. Up to 15 MB each.
        </p>
        <button
          type="button"
          className="btn-accent mt-4 rounded-md px-5 py-2.5 text-sm font-medium disabled:opacity-60"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? "Please wait…" : files.length > 0 ? "Add another file" : "Choose file"}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          accept={ACCEPT}
          disabled={busy}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = "";
            void addFiles(chosen);
          }}
        />
      </div>
      {status ? <p className="mt-3 text-sm text-ink-soft">{status}</p> : null}
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
      {files.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {files.map((file) => (
            <li
              key={file.stored}
              className="flex items-center justify-between gap-3 rounded-md border border-line bg-paper px-3 py-2 text-sm"
            >
              <span>
                {file.name} ({fileSizeLabel(file.size)})
              </span>
              <button
                type="button"
                className="text-sm text-ink-soft"
                disabled={busy}
                onClick={() => void removeFile(file.stored)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
