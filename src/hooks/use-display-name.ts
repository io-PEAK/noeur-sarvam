import { useAuth } from "@/auth/AuthContext";
import { useNutrition } from "@/data/nutrition-context";

/** A single display name shared by the greeting, avatar and profile menu. */
export function useDisplayName(): { full: string; first: string; initial: string; photo: string | null } {
  const { user, demoMode } = useAuth();
  const { profile } = useNutrition();
  const full =
    user?.displayName?.trim() ||
    profile.name?.trim() ||
    user?.email?.split("@")[0] ||
    (demoMode ? "Guest" : "there");
  const first = full.split(" ")[0] || full;
  // A profile photo wins over the Google one; an explicit null means "removed", not "fall back".
  const resolved = profile.photoURL !== undefined ? profile.photoURL : user?.photoURL;
  return { full, first, initial: first.charAt(0).toUpperCase(), photo: resolved || null };
}
