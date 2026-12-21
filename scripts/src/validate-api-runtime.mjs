import process from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_PORT = 65_535;
const MIN_SECRET_LENGTH = 32;

function requiredText(environment, name) {
  const value = String(environment[name] ?? "").trim();
  if (!value) throw new Error(`${name} must be set before starting the production API.`);
  return value;
}

function validatePort(rawPort) {
  const port = Number(rawPort);
  if (!/^\d+$/u.test(String(rawPort).trim()) || !Number.isInteger(port) || port < 1 || port > MAX_PORT) {
    throw new Error("PORT must be an integer between 1 and 65535 before starting the production API.");
  }
}

function validateDatabaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }
  if (!parsed.hostname) {
    throw new Error("DATABASE_URL must include a database host.");
  }
}

export function validateApiRuntime(environment = process.env) {
  if (environment.NODE_ENV !== "production") {
    return { production: false };
  }

  requiredText(environment, "PORT");
  validatePort(environment.PORT);
  const databaseUrl = requiredText(environment, "DATABASE_URL");
  validateDatabaseUrl(databaseUrl);

  const secret = String(
    environment.AUTH_TOKEN_SECRET ?? environment.SESSION_SECRET ?? "",
  ).trim();
  if (!secret) {
    throw new Error(
      "AUTH_TOKEN_SECRET or SESSION_SECRET must be set before starting the production API.",
    );
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `AUTH_TOKEN_SECRET or SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production.`,
    );
  }

  return { production: true };
}

const isEntrypoint = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  try {
    validateApiRuntime();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
