export const PHONE_HOME_OPENING_BUDGET_MS = 10_000;

export function assertPhoneHomeOpeningBudget(elapsedMs: number): void {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new Error(`Home first-view duration is invalid: ${elapsedMs} ms.`);
  }

  if (elapsedMs > PHONE_HOME_OPENING_BUDGET_MS) {
    throw new Error(
      `Home first view took ${elapsedMs} ms; phone budget is ${PHONE_HOME_OPENING_BUDGET_MS} ms.`,
    );
  }
}
