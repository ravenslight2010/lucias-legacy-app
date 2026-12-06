import { describe, expect, it } from "vitest";
import { requireIsolatedApiLoadEnvironment } from "./apiLoadTestSafety";

const METRICS_PATH = "/workspace/generated-artifacts/api-load-workload/metrics.json";

function validEnvironment(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    APP_ENV: "test",
    REPLIT_DEPLOYMENT: "",
    API_LOAD_TEST_DISPOSABLE_DB: "1",
    API_LOAD_TEST_RUNNER: "1",
    E2E_TEST_DB: "1",
    E2E_APPROVED_DESTRUCTIVE_MODE: "1",
    API_LOAD_TEST_POSTGRES_PORT: "5432",
    API_LOAD_TEST_METRICS_PATH: METRICS_PATH,
    DATABASE_URL:
      "postgres://postgres:api-load-ci@127.0.0.1:5432/api_load_test_0123456789abcdef",
  };
}

describe("API load-test database safety boundary", () => {
  it("accepts only the isolated runner's exact local disposable database", () => {
    expect(requireIsolatedApiLoadEnvironment(validEnvironment(), METRICS_PATH))
      .toBe("postgres://postgres:api-load-ci@127.0.0.1:5432/api_load_test_0123456789abcdef");
  });

  it.each([
    ["non-test Node environment", { NODE_ENV: "production" }],
    ["production application environment", { APP_ENV: "prod" }],
    ["deployed runtime", { REPLIT_DEPLOYMENT: "1" }],
    ["missing disposable-database marker", { API_LOAD_TEST_DISPOSABLE_DB: undefined }],
    ["missing runner marker", { API_LOAD_TEST_RUNNER: undefined }],
    ["missing E2E test marker", { E2E_TEST_DB: undefined }],
    ["missing destructive-test approval", { E2E_APPROVED_DESTRUCTIVE_MODE: undefined }],
    ["different loopback port", { API_LOAD_TEST_POSTGRES_PORT: "5433" }],
    ["remote database host", {
      DATABASE_URL:
        "postgres://postgres:api-load-ci@example.test:5432/api_load_test_0123456789abcdef",
    }],
    ["wrong protocol", {
      DATABASE_URL:
        "https://postgres:api-load-ci@127.0.0.1:5432/api_load_test_0123456789abcdef",
    }],
    ["wrong database credentials", {
      DATABASE_URL:
        "postgres://other:wrong@127.0.0.1:5432/api_load_test_0123456789abcdef",
    }],
    ["unrecognized database name", {
      DATABASE_URL: "postgres://postgres:api-load-ci@127.0.0.1:5432/shared",
    }],
    ["query parameters", {
      DATABASE_URL:
        "postgres://postgres:api-load-ci@127.0.0.1:5432/api_load_test_0123456789abcdef?sslmode=require",
    }],
    ["metrics output outside runner path", {
      API_LOAD_TEST_METRICS_PATH: "/tmp/other-output.json",
    }],
  ])("rejects %s before workload setup", (_caseName, overrides) => {
    const environment = { ...validEnvironment(), ...overrides };
    expect(() => requireIsolatedApiLoadEnvironment(environment, METRICS_PATH)).toThrow();
  });

  it("rejects a missing or malformed database URL without exposing it", () => {
    for (const databaseUrl of [undefined, "not a database url"]) {
      const environment = { ...validEnvironment(), DATABASE_URL: databaseUrl };
      expect(() => requireIsolatedApiLoadEnvironment(environment, METRICS_PATH)).toThrow();
    }
  });
});
