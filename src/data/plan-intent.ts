/** Onboarding's plan choice ("paste a plan" / "build my own"), held in memory for a single
 *  Home → Plans hand-off. */
export type PlanIntent = "paste" | "build";

let pending: PlanIntent | null = null;

export function setPlanIntent(intent: PlanIntent | null): void {
  pending = intent;
}

export function takePlanIntent(): PlanIntent | null {
  const intent = pending;
  pending = null;
  return intent;
}
