import { COMPANY_NAME } from "./invite-email";

function runtimeEnv(parts: string[]) {
  // Joined at runtime so the production build does not freeze a missing value.
  // Vercel secrets are available when the site runs, not while it is building.
  return process.env[parts.join("_")];
}

export function authSecret() {
  const value = runtimeEnv(["AUTH", "SECRET"]);
  if (!value) throw new Error("AUTH_SECRET is not set");
  return value;
}

export function appUrl(headers: Headers) {
  const host =
    headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    headers.get("host") ||
    "localhost:3000";
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `http://${host}`;
  }
  const configured = runtimeEnv(["APP", "URL"])?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const forwardedProto = headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const protocol = forwardedProto || "https";
  return `${protocol}://${host}`;
}

export function anthropicApiKey() {
  const value = runtimeEnv(["ANTHROPIC", "API", "KEY"]);
  if (!value) throw new Error("ANTHROPIC_API_KEY is not set");
  return value;
}

export function smtpConfig() {
  return {
    host: runtimeEnv(["SMTP", "HOST"])?.trim() || "",
    port: runtimeEnv(["SMTP", "PORT"])?.trim() || "587",
    user: runtimeEnv(["SMTP", "USER"])?.trim() || "",
    pass: runtimeEnv(["SMTP", "PASS"])?.trim() || "",
    from: runtimeEnv(["MAIL", "FROM"])?.trim() || "",
    fromName: runtimeEnv(["SMTP", "FROM", "NAME"])?.trim() || COMPANY_NAME,
  };
}
