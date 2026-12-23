import { COMPANY_NAME, HR_CONTACT_EMAIL, HR_CONTACT_PHONE } from "@/lib/invite-email";

export function ExpiredInvite() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <div className="mx-auto max-w-xl px-5 py-20">
        <p className="text-xs tracking-wide text-ink-soft">{COMPANY_NAME}</p>
        <h1 className="mt-4 font-serif text-4xl">This assessment link has expired.</h1>
        <p className="mt-6 text-base leading-7 text-ink-soft">
          The last date and time to complete the assessment has passed. Please contact HR at{" "}
          {HR_CONTACT_EMAIL} or {HR_CONTACT_PHONE}.
        </p>
      </div>
    </main>
  );
}
