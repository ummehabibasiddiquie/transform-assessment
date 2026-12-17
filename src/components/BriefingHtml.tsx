import { briefingToHtml } from "@/lib/briefing-html";

export function BriefingHtml({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const html = briefingToHtml(text);
  if (!html) return null;
  return (
    <div
      className={`briefing-html ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
