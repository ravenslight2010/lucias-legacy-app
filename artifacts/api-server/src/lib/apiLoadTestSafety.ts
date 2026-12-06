/**
 * Fail-closed boundary for the synthetic API load suite.
 *
 * The supported runner creates a fresh local PostgreSQL cluster and passes
 * these exact markers to the Vitest child. Keeping this validation pure lets
 * the safety contract be tested without starting PostgreSQL or the workload.
 */
export function requireIsolatedApiLoadEnvironment(
  environment: NodeJS.ProcessEnv,
  metricsPath: string,
): string {
  if (
    environment.NODE_ENV !== "test"
    || environment.API_LOAD_TEST_DISPOSABLE_DB !== "1"
    || environment.API_LOAD_TEST_RUNNER !== "1"
    || environment.E2E_TEST_DB !== "1"
    || environment.E2E_APPROVED_DESTRUCTIVE_MODE !== "1"
    || environment.REPLIT_DEPLOYMENT === "1"
    || /^(production|prod)$/iu.test(environment.APP_ENV ?? "")
  ) {
    throw new Error("API load tests require the isolated disposable test runner.");
  }

  const rawUrl = environment.DATABASE_URL?.trim();
  if (!rawUrl) throw new Error("The isolated API load database URL is missing.");

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(rawUrl);
  } catch {
    throw new Error("The isolated API load database URL is invalid.");
  }

  const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ""));
  if (
    !["postgres:", "postgresql:"].includes(databaseUrl.protocol)
    || databaseUrl.hostname !== "127.0.0.1"
    || !/^[1-9]\d{0,4}$/u.test(databaseUrl.port)
    || Number(databaseUrl.port) > 65_535
    || databaseUrl.port !== environment.API_LOAD_TEST_POSTGRES_PORT
    || databaseUrl.username !== "postgres"
    || databaseUrl.password !== "api-load-ci"
    || databaseUrl.search !== ""
    || databaseUrl.hash !== ""
    || !/^api_load_test_[a-f0-9]{16}$/u.test(databaseName)
  ) {
    throw new Error("API load tests require their named loopback disposable database.");
  }
  if (environment.API_LOAD_TEST_METRICS_PATH !== metricsPath) {
    throw new Error("API load tests require the runner-owned metrics path.");
  }
  return databaseUrl.toString();
}
