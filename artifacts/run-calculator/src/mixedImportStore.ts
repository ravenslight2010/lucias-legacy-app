// Keeps the queued review files on this device so a reload does not drop them.
// Every call is best-effort: without IndexedDB the queue stays in memory only.
import type { MixedImportItem } from "./mixedImportQueue";

const DB_NAME = "run-calc-import-queue";
const STORE = "queues";

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (typeof indexedDB === "undefined") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onerror = () => resolve(undefined);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => { db.close(); resolve(request.result); };
        tx.onerror = tx.onabort = () => { db.close(); resolve(undefined); };
      } catch {
        db.close();
        resolve(undefined);
      }
    };
  });
}

/** Items that were mid-review come back as something the person can act on. */
export function restoredItems(items: MixedImportItem[]): MixedImportItem[] {
  return items.map((item) => {
    if (item.status === "applying" || item.status === "uncertain") {
      return { ...item, status: "uncertain", detail: "The page reloaded during a save. Check Import review history before importing this file again." };
    }
    if (item.status === "preparing" || item.status === "reviewing") {
      return { ...item, status: "queued", detail: "Restored after a reload. Review it again." };
    }
    return item;
  });
}

export async function loadImportQueue(owner: string): Promise<MixedImportItem[]> {
  const saved = await run<MixedImportItem[] | undefined>("readonly", (store) => store.get(owner));
  return Array.isArray(saved) ? restoredItems(saved) : [];
}

export async function saveImportQueue(owner: string, items: MixedImportItem[]): Promise<void> {
  await run("readwrite", (store) => (items.length ? store.put(items, owner) : store.delete(owner)));
}

/** Sign-out drops every saved file, so a shared tablet keeps nothing. */
export async function clearImportQueues(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}
