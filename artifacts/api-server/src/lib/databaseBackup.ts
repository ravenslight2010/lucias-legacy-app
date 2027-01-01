// In-app backup and restore. The PostgreSQL work runs in the operator scripts
// (scripts/src) as child processes, so app and command line share one format.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { dataResetTable, db } from "@workspace/db";

export const RESTORE_GENERATION_SCOPE = "database-restore";

let restoring = false;
export const isRestoring = () => restoring;

function scriptPath(name: string): string | null {
  return [process.cwd(), path.resolve(process.cwd(), "../..")]
    .map((root) => path.join(root, "scripts/src", name))
    .find((candidate) => existsSync(candidate)) ?? null;
}

function run(script: string, args: string[], passphrase: string): Promise<{ ok: boolean; stdout: string }> {
  const file = scriptPath(script);
  if (!file) return Promise.reject(new Error("Backup tools are not installed on this server."));
  const env = { ...process.env, BACKUP_ENCRYPTION_PASSPHRASE: passphrase, BACKUP_ENCRYPTION_PASSPHRASE_FILE: "" };
  return new Promise((resolve) => {
    execFile(process.execPath, [file, ...args], { env, timeout: 10 * 60_000, windowsHide: true },
      (error, stdout) => resolve({ ok: !error, stdout }));
  });
}

async function withTempDir<T>(work: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(tmpdir(), "lucia-db-"));
  try {
    return await work(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Creates an encrypted archive and hands its path to `send` before deleting it. */
export async function withBackupFile(passphrase: string, send: (file: string) => Promise<void>): Promise<void> {
  await withTempDir(async (directory) => {
    const output = path.join(directory, "backup.pgdump.enc");
    const { ok } = await run("postgres-backup.mjs", ["backup", "--output", output], passphrase);
    if (!ok) throw new Error("The backup could not be created.");
    await send(output);
  });
}

/**
 * Replaces the app's data. Returns a message for the manager when it did not
 * happen. While it runs, the maintenance gate refuses all other API requests.
 */
export async function restoreFromArchive(
  archive: Buffer,
  passphrase: string,
  { drainMs = 5_000 }: { drainMs?: number } = {},
): Promise<string | null> {
  if (restoring) return "A restore is already running.";
  restoring = true;
  try {
    // Let requests already in flight finish, and open devices show the notice.
    await new Promise((resolve) => setTimeout(resolve, drainMs));
    return await withTempDir(async (directory) => {
      const input = path.join(directory, "restore.pgdump.enc");
      // Request bytes are intentionally staged only in this server-generated
      // private directory; the restore tool authenticates them before use.
      // codeql[js/http-to-file-access]
      await writeFile(input, archive, { mode: 0o600, flag: "wx" });
      const { ok, stdout } = await run("postgres-app-restore.mjs", [input], passphrase);
      if (ok) return null;
      try {
        return String((JSON.parse(stdout) as { error: string }).error);
      } catch {
        return "Restore failed. Check the server before trying again.";
      }
    });
  } finally {
    restoring = false;
  }
}

/** Goes up with every restore. Devices clear their saved data when it does. */
export async function restoreGeneration(): Promise<number> {
  const [row] = await db.select({ epoch: dataResetTable.epoch }).from(dataResetTable)
    .where(eq(dataResetTable.scope, RESTORE_GENERATION_SCOPE));
  return row?.epoch ?? 0;
}
