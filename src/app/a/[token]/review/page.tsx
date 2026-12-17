import { redirect } from "next/navigation";

export const maxDuration = 60;

export default async function ReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  redirect(`/a/${token}/paper`);
}
