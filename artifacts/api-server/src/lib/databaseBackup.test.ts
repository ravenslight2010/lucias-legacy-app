import { access, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { execFile } = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock("node:child_process", () => ({ execFile }));
vi.mock("@workspace/db", () => ({
  dataResetTable: { epoch: "epoch", scope: "scope" },
  db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
}));

const { restoreFromArchive } = await import("./databaseBackup");

describe("restore archive staging", () => {
  let capturedPath = "";
  let capturedBytes = Buffer.alloc(0);
  let capturedMode = 0;

  beforeEach(() => {
    capturedPath = "";
    capturedBytes = Buffer.alloc(0);
    capturedMode = 0;
    execFile.mockReset().mockImplementation((_executable, args, _options, done) => {
      const restoreScript = String(args[0]);
      const archivePath = String(args[1]);
      if (!restoreScript.endsWith("postgres-app-restore.mjs")) {
        done(new Error("Unexpected child process"));
        return;
      }
      capturedPath = archivePath;
      void (async () => {
        capturedBytes = await readFile(archivePath);
        capturedMode = (await stat(archivePath)).mode & 0o777;
        done(new Error("Restore rejected"), JSON.stringify({ error: "The backup could not be read." }));
      })().catch((error: unknown) => done(error));
    });
  });

  it("stages uploads under a generated private path and removes them afterward", async () => {
    const archive = Buffer.from("synthetic encrypted archive fixture");
    const result = await restoreFromArchive(archive, "synthetic-test-passphrase", { drainMs: 0 });

    expect(result).toBe("The backup could not be read.");
    expect(capturedPath).toContain(path.join(tmpdir(), "lucia-db-"));
    expect(path.basename(capturedPath)).toBe("restore.pgdump.enc");
    expect(capturedBytes).toEqual(archive);
    if (process.platform !== "win32") expect(capturedMode).toBe(0o600);
    expect(execFile).toHaveBeenCalledTimes(1);
    await expect(access(capturedPath)).rejects.toThrow();
  });
});
