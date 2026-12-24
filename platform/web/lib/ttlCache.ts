// Small in-memory cache with a time limit, shared by everything in this server
// process. Two things matter on exam days:
//   1. A result worked out once is reused for the next `ttlMs` — 500 students
//      opening their dashboard together no longer redo the same folder-tree
//      load and counts 500 times.
//   2. Requests that arrive WHILE the result is being worked out wait for that
//      one computation instead of starting their own (no pile-up).
// A failed computation is never kept. Stale for at most `ttlMs`, so a folder or
// test an admin just added can take up to that long to show for students.
type Entry = { at: number; value?: unknown; pending?: Promise<unknown> };
const store = new Map<string, Entry>();
const MAX_ENTRIES = 2000;

export async function cached<T>(key: string, ttlMs: number, compute: () => Promise<T>): Promise<T> {
  // Kill switch: LIST_CACHE_OFF=1 makes every call work it out fresh (as before).
  if (process.env.LIST_CACHE_OFF === "1") return compute();
  const now = Date.now();
  const hit = store.get(key);
  if (hit) {
    if (hit.pending) return hit.pending as Promise<T>;
    if (now - hit.at < ttlMs) return hit.value as T;
  }
  const pending = compute().then(
    (value) => {
      store.set(key, { at: Date.now(), value });
      return value;
    },
    (err) => {
      store.delete(key);
      throw err;
    }
  );
  store.set(key, { at: now, pending });
  if (store.size > MAX_ENTRIES) {
    for (const [k, e] of Array.from(store.entries())) {
      if (!e.pending && now - e.at >= ttlMs) store.delete(k);
      if (store.size <= MAX_ENTRIES * 0.8) break;
    }
  }
  return pending;
}

// Drop everything (used by tests, and by admin actions that must show at once).
export function clearCache(prefix = "") {
  for (const k of Array.from(store.keys())) if (!prefix || k.startsWith(prefix)) store.delete(k);
}

export const CACHE_MS = Number(process.env.LIST_CACHE_MS ?? 30000);
