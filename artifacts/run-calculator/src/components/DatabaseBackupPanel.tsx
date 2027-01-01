import { useEffect, useState } from "react";

const button =
  "min-h-[48px] rounded-md border border-border px-3 text-sm font-medium hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const field = "min-h-[48px] w-full rounded-md border border-border bg-background px-3 text-sm";

// Header values must be ASCII, so non-ASCII passphrases travel base64-encoded.
const encode = (value: string) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));

async function errorText(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return body.error ?? fallback;
}

async function downloadBackup(passphrase: string): Promise<void> {
  const response = await fetch("/api/database-backup/download", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passphrase }),
  });
  if (!response.ok) throw new Error(await errorText(response, "The backup could not be created."));
  const name = /filename="?([^";]+)/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name ?? "lucia-backup.pgdump.enc";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Manager controls for backing up and restoring the database. */
export function DatabaseBackupPanel() {
  const [supported, setSupported] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    void (async () => {
      try {
        const response = await fetch("/api/database-backup", { credentials: "include", cache: "no-store" });
        const body = response.ok ? await response.json() as { supported?: boolean } : null;
        if (!stopped) setSupported(body?.supported === true);
      } catch {
        // Hidden while the server is unreachable.
      }
    })();
    return () => { stopped = true; };
  }, []);

  if (!supported) return null;

  const attempt = async (work: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setMessage(await work());
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Could not reach the server.");
    }
    setBusy(false);
  };

  const backUp = () => attempt(async () => {
    await downloadBackup(passphrase);
    return "Backup downloaded. Keep the passphrase somewhere safe; the file cannot be opened without it.";
  });

  const restore = () => attempt(async () => {
    const response = await fetch("/api/database-backup/restore", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Backup-Passphrase": encode(passphrase),
        "X-Account-Password": encode(password),
        "X-Restore-Confirm": confirmation,
      },
      body: file,
    });
    if (!response.ok) throw new Error(await errorText(response, "The restore failed."));
    return "Restore finished. This device will reload and you will sign in again.";
  });

  const longEnough = passphrase.length >= 16;

  return (
    <section className="space-y-2 border-t border-border/70 pt-3 text-sm" data-testid="database-backup-panel">
      <h3 className="font-semibold">Database backup</h3>
      <label className="block space-y-1">
        <span>Backup passphrase (16–1024 characters)</span>
        <input type="password" autoComplete="off" className={field} value={passphrase}
          maxLength={1024}
          onChange={(event) => setPassphrase(event.target.value)} />
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button type="button" className={button} aria-expanded={restoreOpen} disabled={busy}
          onClick={() => setRestoreOpen(!restoreOpen)}>Restore a backup</button>
        <button type="button" className={button} disabled={busy || !longEnough} onClick={() => void backUp()}>
          Download backup
        </button>
      </div>
      {restoreOpen && (
        <div className="space-y-2 rounded-md border border-amber-500/60 p-3">
          <p>
            Restoring replaces all current data, including staff accounts. Anything entered after the backup
            was made is lost, and everyone is signed out. Download a backup of the current data first.
            Enter the passphrase of the file you are restoring above.
          </p>
          <label className="block space-y-1">
            <span>Backup file</span>
            <input type="file" className={field} accept=".enc"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <label className="block space-y-1">
            <span>Your account password</span>
            <input type="password" autoComplete="current-password" className={field} value={password}
              maxLength={1024}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="block space-y-1">
            <span>Type RESTORE to confirm</span>
            <input className={field} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </label>
          <div className="flex justify-end">
            <button type="button" className={button}
              disabled={busy || !longEnough || !file || !password || confirmation !== "RESTORE"}
              onClick={() => void restore()}>Replace data with this backup</button>
          </div>
        </div>
      )}
      <p role="status" aria-live="polite">{busy ? "Working. Keep this window open." : message}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section>
  );
}
