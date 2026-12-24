/**
 * The two ways Noeur lets an account sign in. Google keeps its own address even
 * when the account email changes, so each method carries the address it uses.
 */
export type SignInMethodId = "google.com" | "password";

export interface SignInMethod {
  id: SignInMethodId;
  /** The address this method signs in with; null when the provider did not report one. */
  email: string | null;
}

export interface ProviderLike {
  providerId: string;
  email?: string | null;
}

const ORDER: SignInMethodId[] = ["google.com", "password"];

/**
 * Read Firebase's provider list into the methods the app understands. Firebase can expose more
 * than one google.com row after an email change, and the password row's address can lag, so
 * duplicates collapse and the account email wins for the password method.
 */
export function readSignInMethods(
  providerData: readonly ProviderLike[],
  accountEmail: string | null,
): SignInMethod[] {
  const found = new Map<SignInMethodId, SignInMethod>();

  for (const provider of providerData) {
    if (provider.providerId !== "google.com" && provider.providerId !== "password") continue;
    const id: SignInMethodId = provider.providerId;
    const email =
      id === "password"
        ? accountEmail ?? provider.email ?? null
        : provider.email ?? null;
    const existing = found.get(id);
    // Keep the first row that actually names an address; never let a blank one
    // overwrite it.
    if (!existing || (!existing.email && email)) {
      found.set(id, { id, email });
    }
  }

  return ORDER.flatMap((id) => {
    const method = found.get(id);
    return method ? [method] : [];
  });
}

/**
 * Whether the account carries a password credential. Deleting the account must then ask for that
 * password; a Google-only account confirms through Google instead and never sees a password field.
 */
export function accountHasPassword(providers: readonly string[]): boolean {
  return providers.includes("password");
}

/** A short trailing value for the Settings row. */
export function signInMethodSummary(methods: readonly SignInMethod[]): string {
  if (methods.length > 1) return "2 methods";
  if (methods[0]?.id === "google.com") return "Google";
  if (methods[0]?.id === "password") return "Email & password";
  return "None";
}
