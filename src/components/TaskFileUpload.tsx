"use client";

import { useState } from "react";

export type UploadedFile = { name: string; size: number; stored: string };

export function TaskFileUpload({
  taskId,
  files,
  onChange,
}: {
  taskId: string;
  files: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function addFiles(chosen: File[]) {
    if (chosen.length === 0) return;
    setBusy(true);
    setError("");
    let current = files;
    for (const file of chosen) {
      const body = new FormData();
      body.set("taskId", taskId);
      body.set("file", file);
      const response = await fetch("/api/upload", { method: "POST", body });
      const payload = (await response.json()) as { error?: string; file?: UploadedFile };
      if (!response.ok || !payload.file) {
        setError(payload.error ?? "Could not upload that file.");
        break;
      }
      current = [...current.filter((item) => item.stored !== payload.file!.stored), payload.file];
      onChange(current);
    }
    setBusy(false);
  }

  return (
    <div className="mt-5">
      <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">Working files</p>
      <p className="mt-1 text-sm leading-6 text-ink-soft">
        Optional. Zip, Excel, Word, or PDF, up to 15 MB each.
      </p>
      <input
        type="file"
        multiple
        className="mt-3 text-sm"
        accept=".zip,.xlsx,.xls,.docx,.doc,.pdf,.csv"
        disabled={busy}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          event.target.value = "";
          void addFiles(chosen);
        }}
      />
      {busy ? <p className="mt-2 text-sm text-ink-soft">Uploading…</p> : null}
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
      {files.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm">
          {files.map((file) => (
            <li key={file.stored}>
              {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
