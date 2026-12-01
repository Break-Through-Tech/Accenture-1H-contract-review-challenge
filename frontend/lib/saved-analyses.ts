import type { SourceKind } from "@/components/analyze/extract-text";
import type { ContractDetail } from "@/lib/types";

// The /analyze batch is kept in this browser's IndexedDB (not on any server) so it survives
// navigation and reloads. IndexedDB rather than localStorage: one contract can be hundreds of KB.
export interface SavedItem {
  key: string;
  name: string;
  title: string;
  kind: SourceKind;
  // Records written before pending items were saved have no phase; they are all "done".
  phase?: "ready" | "blocked" | "error" | "done";
  size?: number;
  pages?: number;
  text?: string;
  warning?: string;
  error?: string;
  durationMs?: number;
  result?: ContractDetail;
  savedAt: number;
}

const DB_NAME = "contract-risk-review";
const STORE = "analyses";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function listSavedItems(): Promise<SavedItem[]> {
  const all = await withStore<SavedItem[]>("readonly", (s) => s.getAll());
  return all.sort((a, b) => a.savedAt - b.savedAt);
}

export const saveItem = (rec: SavedItem) => withStore("readwrite", (s) => s.put(rec)).then(() => undefined);
export const deleteSavedItem = (key: string) => withStore("readwrite", (s) => s.delete(key)).then(() => undefined);
