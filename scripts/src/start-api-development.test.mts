import assert from "node:assert/strict";
import test from "node:test";
import { startApiDevelopment } from "./start-api-development.mts";

test("development startup applies protections before starting the API", async () => {
  const commands: string[][] = [];
  // REPLIT_ENVIRONMENT describes Replit infrastructure, not an app deployment.
  await startApiDevelopment({ NODE_ENV: "development", REPLIT_ENVIRONMENT: "production" }, async (command, args) => {
    commands.push([command, ...args]);
  });
  assert.deepEqual(commands, [
    ["pnpm", "--filter", "@workspace/db", "run", "apply-audit-log-protection"],
    ["pnpm", "--filter", "@workspace/api-server", "run", "dev:without-schema-push"],
  ]);
});

test("development startup refuses confirmed production environments", async () => {
  for (const environment of [
    { NODE_ENV: "production" },
    { REPLIT_DEPLOYMENT: "1" },
    { RENDER: "true" },
  ]) {
    await assert.rejects(startApiDevelopment(environment, async () => {
      assert.fail("No subprocess may run in production");
    }), /Refusing API development startup/);
  }
});

test("a protection failure prevents the API from starting", async () => {
  let commands = 0;
  await assert.rejects(startApiDevelopment({}, async () => {
    commands += 1;
    throw new Error("Protection installation failed");
  }), /Protection installation failed/);
  assert.equal(commands, 1);
});
