export function CandidateFiles({
  files,
}: {
  files: { id: string; fileName: string; fileUrl: string; access: string }[];
}) {
  if (files.length === 0) return null;
  return (
    <section className="space-y-3 rounded-lg border border-staff-line p-5">
      <h2 className="font-serif text-2xl text-staff-strong">Live files</h2>
      <ul className="space-y-2 text-sm">
        {files.map((file) => (
          <li key={file.id}>
            {file.fileUrl ? (
              <a className="text-staff-accent" href={file.fileUrl} target="_blank" rel="noreferrer">
                {file.fileName || "Candidate file"}
              </a>
            ) : (
              <span>{file.fileName || "Candidate file"}</span>
            )}
            <span className="text-staff-muted">
              {" "}
              · {file.access === "VIEW" ? "View-only" : "Edit access"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
