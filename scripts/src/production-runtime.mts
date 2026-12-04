export type RuntimeEnvironment = Record<string, string | undefined>;

/** Development commands must never apply schema protections in production. */
export function isConfirmedProductionRuntime(env: RuntimeEnvironment): boolean {
  return env.NODE_ENV === "production"
    || env.REPLIT_DEPLOYMENT === "1"
    || env.RENDER === "true";
}
