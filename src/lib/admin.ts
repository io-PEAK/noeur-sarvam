/** Domains assumed for allowlist entries written without an @. */
const DEFAULT_ADMIN_DOMAINS = ["gmail.com"];

/** Usernames or full emails that may open the FAQ vote screen; matches ADMIN_EMAILS in worker-reset/wrangler.toml. */
export const ADMIN_EMAILS: string[] = ["support.unihaul", "shivamnagar3931"];

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return ADMIN_EMAILS.some((entry) => {
    const allowed = entry.trim().toLowerCase();
    return allowed.includes("@")
      ? allowed === normalized
      : DEFAULT_ADMIN_DOMAINS.some((domain) => `${allowed}@${domain}` === normalized);
  });
}
