import { redirect } from "next/navigation";

export default async function CandidateTaskPage({
  params,
}: {
  params: Promise<{ token: string; sequence: string }>;
}) {
  const { token, sequence } = await params;
  redirect(`/a/${token}/paper?task=${encodeURIComponent(sequence)}`);
}
