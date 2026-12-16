import assert from "node:assert/strict";
import test from "node:test";
import { validateApiRuntime } from "./validate-api-runtime.mjs";

const validEnvironment = {
  NODE_ENV: "production",
  PORT: "8080",
  DATABASE_URL: "postgresql://app:password@db.example.test:5432/lucia",
  AUTH_TOKEN_SECRET: "a-production-session-secret-that-is-long-enough",
};

test("production preflight accepts a valid runtime", () => {
  assert.deepEqual(validateApiRuntime(validEnvironment), { production: true });
});

test("development startup does not require production settings", () => {
  assert.deepEqual(validateApiRuntime({ NODE_ENV: "development" }), { production: false });
});

test("production preflight rejects missing required settings without exposing values", () => {
  assert.throws(
    () => validateApiRuntime({ NODE_ENV: "production" }),
    /PORT must be set/,
  );
  assert.throws(
    () => validateApiRuntime({ ...validEnvironment, DATABASE_URL: "not-a-url" }),
    /valid PostgreSQL connection URL/,
  );
  assert.throws(
    () => validateApiRuntime({ ...validEnvironment, AUTH_TOKEN_SECRET: undefined }),
    /AUTH_TOKEN_SECRET or SESSION_SECRET must be set/,
  );
});

test("production preflight rejects invalid ports and weak secrets", () => {
  assert.throws(
    () => validateApiRuntime({ ...validEnvironment, PORT: "70000" }),
    /between 1 and 65535/,
  );
  assert.throws(
    () => validateApiRuntime({ ...validEnvironment, AUTH_TOKEN_SECRET: "too-short" }),
    /at least 32 characters/,
  );
});
